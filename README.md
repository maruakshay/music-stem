# Music Expander

Built by [Akshay Maru](https://akshaymaru.xyz).

Splits a song into vocals, drums, bass, guitar, piano and everything else, then gives you a
six-slider mixer, an octave-by-octave keyboard and a chord sheet. Everything runs on your computer.

## Set up

You need Node 22 or newer, pnpm, [uv](https://docs.astral.sh/uv/) and ffmpeg.

```bash
pnpm install
pnpm engine:install
pnpm dev
```

The first song also downloads the separation model.

## How it works

| Part | Where |
| --- | --- |
| Link import (YouTube directly; Spotify and Apple Music by matching name and length) | `engine/fetch.py` |
| Stem separation (Demucs `htdemucs_6s`) | `engine/worker.py` |
| Beats, key, chords, sections, notes | `engine/analysis.py` |
| Job queue and files | `lib/server/store.ts`, `app/api/tracks` |
| Playback, octave filters, loop, WAV export | `lib/engine.ts` |
| Interface | `components` |

Processed songs live in `data/tracks`, one folder each. To rerun only the analysis on one:

```bash
engine/.venv/bin/python engine/check.py data/tracks/<id>
```

## Hosting

Processing needs a long-running machine with several gigabytes of memory, so it will not run on
serverless hosting. There are no accounts: anyone who can reach the server can use it.

Only import music you have the right to use. Downloading from YouTube is against its terms unless
YouTube or the rights holder allows it.
