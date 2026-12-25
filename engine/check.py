"""Re-runs analysis on a finished track without separating it again.

Usage: python check.py <track_dir>
"""
import json
import sys
import time
from pathlib import Path

import soundfile as sf

from analysis import FLATS, SHARPS, analyse

folder = Path(sys.argv[1])
stems = {n: sf.read(folder / f"{n}.flac", dtype="float32")[0].T
         for n in ["vocals", "drums", "bass", "guitar", "piano", "other"]}
t0 = time.time()
r, notes = analyse(stems, 44100, lambda f: print(f"{f:.2f} {time.time() - t0:.1f}s", end=" | "))
old = json.loads((folder / "analysis.json").read_text())
(folder / "analysis.json").write_text(json.dumps({**r, "stems": old["stems"]}))
(folder / "notes.bin").write_bytes(notes.tobytes())
status = json.loads((folder / "status.json").read_text())
(folder / "status.json").write_text(json.dumps({**status, "key": r["key"]["name"], "bpm": r["bpm"]}))
names = FLATS if r["key"]["flats"] else SHARPS
label = ["-" if c is None else names[c["root"]] + c["quality"] + ("" if c["bass"] is None else "/" + names[c["bass"]])
         for c in r["chords"]]
print(f"\n{r['key']['name']}, {r['bpm']} bpm, {r['meter']}/4 from beat {r['downbeat']}")
for i in range(r["downbeat"], len(label), r["meter"]):
    print(" ".join(dict.fromkeys(label[i:i + r["meter"]])), end=" | ")
print("\n", [(s["label"], round(s["start"], 1)) for s in r["sections"]])
