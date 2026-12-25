"""Processes one track folder: fetch -> separate -> analyse.

Usage: python worker.py <track_dir>
The folder must hold a status.json. Progress is written back to that file, which
the web app polls.
"""

import json
import os
import subprocess
import sys
import time
import traceback
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import numpy as np

from analysis import analyse
from fetch import fetch_audio

SR = 44100
MAX_SECONDS = 12 * 60
STEMS = ["vocals", "drums", "bass", "guitar", "piano", "other"]


class UserError(Exception):
    """An error whose message is safe and useful to show in the app."""


class Status:
    def __init__(self, folder: Path):
        self.path = folder / "status.json"
        self.data = json.loads(self.path.read_text())
        self.last = 0.0

    def set(self, **values):
        self.data.update(values)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        tmp.replace(self.path)

    def progress(self, stage: str, fraction: float):
        now = time.time()
        if stage == self.data.get("stage") and now - self.last < 0.4:
            return
        self.last = now
        self.set(stage=stage, progress=round(float(min(max(fraction, 0), 1)), 3))


def probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)],
        capture_output=True, text=True,
    )
    info = json.loads(out.stdout or "{}")
    if not any(s.get("codec_type") == "audio" for s in info.get("streams", [])):
        raise UserError("That file has no audio in it. Try an MP3, WAV, FLAC or M4A.")
    return info["format"]


def decode(path: Path) -> np.ndarray:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-t", str(MAX_SECONDS + 5),
         "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True,
    )
    audio = np.frombuffer(out.stdout, dtype=np.float32)
    if audio.size < SR * 4:
        raise UserError("That audio could not be read, or it is shorter than two seconds.")
    return audio.reshape(-1, 2).T.copy()


def separate(mix: np.ndarray, on_progress) -> dict:
    import demucs.apply as demucs_apply
    import torch
    from demucs.pretrained import get_model

    model = get_model("htdemucs_6s")
    model.eval()
    wav = torch.from_numpy(mix)
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8

    class ProgressBar:
        """Stands in for tqdm so chunk progress reaches the app."""

        def __init__(self, items, **_):
            self.items = list(items)

        def __iter__(self):
            for i, item in enumerate(self.items):
                yield item
                on_progress((i + 1) / len(self.items))

    class FakeTqdm:
        tqdm = ProgressBar

    demucs_apply.tqdm = FakeTqdm

    if torch.cuda.is_available():
        devices = ["cuda", "cpu"]
    elif torch.backends.mps.is_available():
        devices = ["mps", "cpu"]
    else:
        devices = ["cpu"]
    for device in devices:
        try:
            with torch.no_grad():
                out = demucs_apply.apply_model(
                    model, ((wav - mean) / std)[None], device=device,
                    shifts=0, split=True, overlap=0.25, progress=True,
                )[0]
            break
        except RuntimeError:
            if device == devices[-1]:
                raise
            traceback.print_exc()
    out = (out * std + mean / len(model.sources)).cpu().numpy()
    return {name: out[i] for i, name in enumerate(model.sources)}


def peaks(audio: np.ndarray, buckets: int = 900) -> list:
    mono = np.abs(audio).max(0)
    edges = np.linspace(0, mono.size, buckets + 1).astype(int)
    return [round(float(mono[a:max(b, a + 1)].max()), 3) for a, b in zip(edges[:-1], edges[1:])]


def run(folder: Path, status: Status):
    import soundfile as sf

    source = next((p for p in folder.glob("source.*")), None)
    if source is None:
        status.progress("fetch", 0)
        source = fetch_audio(status.data["url"], folder, status, UserError, MAX_SECONDS)

    fmt = probe(source)
    tags = {k.lower(): v for k, v in fmt.get("tags", {}).items()}
    if status.data.get("source") == "file":
        status.set(
            title=tags.get("title") or status.data["title"],
            artist=tags.get("artist") or status.data.get("artist", ""),
        )
    if float(fmt.get("duration", 0)) > MAX_SECONDS:
        raise UserError("That track is longer than 12 minutes. Trim it and try again.")

    mix = decode(source)
    status.set(duration=mix.shape[1] / SR)
    if np.abs(mix).max() < 1e-4:
        raise UserError("That track is silent.")

    status.progress("separate", 0)
    stems = separate(mix, lambda f: status.progress("separate", f))

    # One shared gain keeps the balance between stems and avoids clipping.
    instrumental = sum(stems[s] for s in STEMS if s != "vocals")
    top = max(np.abs(a).max() for a in [*stems.values(), instrumental])
    gain = min(1.0, 0.99 / float(top))
    status.progress("save", 0)
    info = {}
    for i, name in enumerate(STEMS):
        audio = stems[name] * gain
        sf.write(folder / f"{name}.flac", audio.T, SR, subtype="PCM_16")
        rms = 20 * np.log10(np.sqrt(np.mean(audio**2)) + 1e-9)
        info[name] = {"peaks": peaks(audio), "db": round(float(rms), 1)}
        status.progress("save", (i + 1) / 7)
    sf.write(folder / "instrumental.flac", (instrumental * gain).T, SR, subtype="PCM_16")
    del instrumental, mix

    status.progress("analyse", 0)
    result, notes = analyse(stems, SR, lambda f: status.progress("analyse", f))
    result["stems"] = info
    (folder / "notes.bin").write_bytes(notes.tobytes())
    (folder / "analysis.json").write_text(json.dumps(result))
    status.set(status="ready", stage="done", progress=1, key=result["key"]["name"], bpm=result["bpm"])


def main():
    folder = Path(sys.argv[1]).resolve()
    status = Status(folder)
    status.set(status="processing", error=None)
    try:
        run(folder, status)
    except UserError as e:
        status.set(status="failed", error=str(e))
        sys.exit(2)
    except Exception:
        traceback.print_exc()
        status.set(status="failed", error="Something broke while processing this track. Details are in worker.log.")
        sys.exit(1)


if __name__ == "__main__":
    main()
