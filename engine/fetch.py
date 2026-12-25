"""Turns a link into an audio file.

YouTube links are read directly. Spotify and Apple Music streams are encrypted, so
those links only supply the song's name, artist and length, which are used to find
the same recording on YouTube.
"""

import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

VARIANTS = ["live", "cover", "remix", "karaoke", "instrumental", "sped up", "slowed", "reverb",
            "nightcore", "8d", "reaction", "tutorial", "lesson", "acoustic", "1 hour", "loop"]


def _get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", "replace")


def spotify_song(url: str, UserError) -> dict:
    m = re.search(r"/track/([A-Za-z0-9]+)", url)
    if not m:
        raise UserError("Use a link to a single Spotify song, not an album or playlist.")
    html = _get(f"https://open.spotify.com/embed/track/{m[1]}")
    data = re.search(r'__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    try:
        e = json.loads(data[1])["props"]["pageProps"]["state"]["data"]["entity"]
        return {"title": e["name"], "artist": ", ".join(a["name"] for a in e["artists"]),
                "seconds": e["duration"] / 1000}
    except (TypeError, KeyError, ValueError):
        raise UserError("Spotify did not return that song. Check the link, or upload the file.")


def apple_song(url: str, UserError) -> dict:
    parsed = urllib.parse.urlparse(url)
    song = urllib.parse.parse_qs(parsed.query).get("i", [None])[0]
    if not song:
        m = re.search(r"/song/(?:[^/]+/)?(\d+)", parsed.path)
        song = m[1] if m else None
    if not song or not song.isdigit():
        raise UserError("Use a link to a single Apple Music song, not an album or playlist.")
    country = re.match(r"/([a-z]{2})/", parsed.path)
    data = json.loads(_get(f"https://itunes.apple.com/lookup?id={song}&country={country[1] if country else 'us'}"))
    hit = next((r for r in data.get("results", []) if r.get("trackName")), None)
    if not hit:
        raise UserError("Apple Music did not return that song. Check the link, or upload the file.")
    return {"title": hit["trackName"], "artist": hit["artistName"], "seconds": hit["trackTimeMillis"] / 1000}


def _words(text: str) -> set:
    return set(re.findall(r"\w+", text.lower()))


def pick_match(song: dict, entries: list):
    """Prefers the right length, the right words, and no 'live' or 'remix' surprises."""
    wanted = f"{song['title']} {song['artist']}".lower()
    want = _words(wanted)
    best, best_score = None, -1e9
    for rank, e in enumerate(entries):
        if not e or not e.get("duration"):
            continue
        title = (e.get("title") or "").lower()
        have = _words(f"{title} {e.get('channel') or ''}")
        diff = abs(e["duration"] - song["seconds"])
        score = 40 * len(want & have) / max(len(want), 1) - 2 * min(diff, 60) - rank
        score -= sum(25 for v in VARIANTS if re.search(rf"\b{v}\b", title) and v not in wanted)
        if diff <= 25 and score > best_score:
            best, best_score = e, score
    return best


def fetch_audio(url: str, folder: Path, status, UserError, max_seconds: int) -> Path:
    import yt_dlp

    def hook(d):
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if d["status"] == "downloading" and total:
            status.progress("fetch", d["downloaded_bytes"] / total)

    base = {"quiet": True, "no_warnings": True, "noplaylist": True, "js_runtimes": {"node": {}},
            "socket_timeout": 20}
    host = urllib.parse.urlparse(url).hostname or ""
    song = None
    try:
        if host == "open.spotify.com":
            song = spotify_song(url, UserError)
        elif host == "music.apple.com":
            song = apple_song(url, UserError)
        if song:
            status.set(title=song["title"], artist=song["artist"])
            with yt_dlp.YoutubeDL({**base, "extract_flat": True}) as ydl:
                found = ydl.extract_info(f"ytsearch8:{song['artist']} {song['title']}", download=False)
            match = pick_match(song, found.get("entries") or [])
            if not match:
                raise UserError("No recording of the same length turned up for that song. Upload the file instead.")
            url = f"https://www.youtube.com/watch?v={match['id']}"
            status.set(match={"title": match.get("title"), "url": url})

        opts = {**base, "format": "bestaudio/best", "outtmpl": str(folder / "source.%(ext)s"),
                "progress_hooks": [hook]}
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
            if info.get("is_live"):
                raise UserError("That is a live stream. Use a finished video.")
            if (info.get("duration") or 0) > max_seconds:
                raise UserError("That video is longer than 12 minutes. Use a shorter one.")
            if not song:
                status.set(title=info.get("track") or info.get("title") or "Untitled",
                           artist=info.get("artist") or info.get("channel") or "")
            ydl.process_ie_result(info, download=True)
    except yt_dlp.utils.DownloadError as e:
        print(e)
        raise UserError("YouTube would not hand over that video. It may be private, restricted or blocked. "
                        "Upload the file instead.")
    except OSError as e:
        print(e)
        raise UserError("The link could not be reached. Check your connection and try again.")

    files = [p for p in folder.glob("source.*") if p.suffix != ".part"]
    if not files:
        raise UserError("The download finished without a file. Try again, or upload the song.")
    return files[0]
