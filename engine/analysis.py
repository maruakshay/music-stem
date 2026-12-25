"""Beats, key, chords, sections and a per-stem note map, all from separated stems.

Chords are read from the pitched stems only. Leaving out drums and vocals removes
most of the noise that makes chord detection on a full mix unreliable.
"""

import librosa
import numpy as np

SR = 22050
HOP = 1024
NOTE_STEMS = ["vocals", "bass", "guitar", "piano", "other"]
NOTE_BINS = 84  # C1 to B7
SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

# suffix -> (intervals, prior). Richer chords must earn their extra note.
QUALITIES = {
    "": ([0, 4, 7], 0.0),
    "m": ([0, 3, 7], 0.0),
    "7": ([0, 4, 7, 10], -0.035),
    "maj7": ([0, 4, 7, 11], -0.03),
    "m7": ([0, 3, 7, 10], -0.03),
    "sus4": ([0, 5, 7], -0.05),
    "dim": ([0, 3, 6], -0.05),
}
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def unit(x, axis=0):
    return x / (np.linalg.norm(x, axis=axis, keepdims=True) + 1e-9)


def find_key(profile):
    scores = [(np.corrcoef(np.roll(p, r), profile)[0, 1], r, mode)
              for r in range(12) for p, mode in ((MAJOR, "major"), (MINOR, "minor"))]
    return max(scores)[1:]


def uses_flats(root, mode):
    relative_major = root if mode == "major" else (root + 3) % 12
    return relative_major in (5, 10, 3, 8, 1)


def track_beats(drums, mix, duration):
    strong = np.sqrt(np.mean(drums**2)) > 0.12 * np.sqrt(np.mean(mix**2))
    onset = librosa.onset.onset_strength(y=drums if strong else mix, sr=SR, hop_length=512)
    _, beats = librosa.beat.beat_track(onset_envelope=onset, sr=SR, hop_length=512, trim=False)
    beats = librosa.frames_to_time(beats, sr=SR, hop_length=512)
    if len(beats) < 8:
        beats = np.arange(0, duration, 0.5)
    step = float(np.median(np.diff(beats)))
    while beats[0] - step > -0.05:
        beats = np.insert(beats, 0, max(beats[0] - step, 0))
    while beats[-1] + step < duration - 0.1:
        beats = np.append(beats, beats[-1] + step)
    # A straight-line fit gives a steadier tempo than the median, which snaps to frames.
    slope = np.polyfit(np.arange(len(beats)), beats, 1)[0]
    return beats, 60 / slope


def find_meter(chroma, chords, low_onset):
    """Chords tend to change, and kicks tend to land, on the first beat of a bar."""
    novelty = np.concatenate([[0], 1 - np.sum(chroma[:, 1:] * chroma[:, :-1], axis=0)])
    change = np.array([0.0] + [float(a != b) for a, b in zip(chords[:-1], chords[1:])])
    # Named changes count most: raw novelty also reacts to every melody note.
    score = sum(w * x / (x.mean() + 1e-9) for w, x in ((1, change), (0.4, novelty), (0.3, low_onset)))

    def best(m):
        means = [score[p::m].mean() for p in range(m)]
        return max(means) - np.mean(means), int(np.argmax(means))

    four, three = best(4), best(3)
    return (3, three[1]) if three[0] > 1.5 * four[0] and three[0] > 0.3 else (4, four[1])


def find_chords(chroma, bass, energy, key, bar=None):
    names, templates, priors = [], [], []
    for root in range(12):
        for suffix, (intervals, prior) in QUALITIES.items():
            t = np.zeros(12)
            t[[(root + i) % 12 for i in intervals]] = 1
            t[root] = 1.15
            scale = [0, 2, 4, 5, 7, 9, 11] if key[1] == "major" else [0, 2, 3, 5, 7, 8, 10]
            outside = sum((root + i - key[0]) % 12 not in scale for i in intervals)
            names.append((root, suffix))
            templates.append(t)
            priors.append(prior - 0.015 * outside)
    templates = unit(np.array(templates), axis=1)
    roots = np.array([r for r, _ in names])
    score = templates @ unit(chroma) + 0.14 * unit(bass)[roots] + np.array(priors)[:, None]
    # The last state is "no chord", which wins only when the pitched stems go quiet.
    score = np.vstack([score, np.where(energy < 0.03, 2.0, 0.3)])

    # Once bars are known, a change is cheap on beat 1, normal mid-bar and costly elsewhere.
    # Many songs play only a bass note on beat 1, which would otherwise delay the change.
    cost = np.full(score.shape[1], 0.12)
    if bar:
        meter, down = bar
        phase = (np.arange(len(cost)) - down) % meter
        cost = np.where(phase == 0, 0.05, np.where((meter == 4) & (phase == 2), 0.16, 0.4))
    n, t = score.shape
    total = score[:, 0].copy()
    back = np.zeros((n, t), dtype=int)
    for i in range(1, t):
        j = int(total.argmax())
        switch = total[j] - cost[i]
        back[:, i] = np.where(total >= switch, np.arange(n), j)
        total = np.maximum(total, switch) + score[:, i]
    path = np.zeros(t, dtype=int)
    path[-1] = total.argmax()
    for i in range(t - 1, 0, -1):
        path[i - 1] = back[path[i], i]

    out = [None] * t
    start = 0
    for i in range(1, t + 1):
        if i < t and path[i] == path[start]:
            continue
        if path[start] < len(names):
            root, suffix = names[path[start]]
            low = bass[:, start:i].mean(1)
            lowest = int(low.argmax())
            tones = [(root + x) % 12 for x in QUALITIES[suffix][0]]
            slash = lowest if lowest in tones[1:] and low[lowest] > 1.8 * low[root] else None
            for b in range(start, i):
                out[b] = {"root": root, "quality": suffix, "bass": slash}
        start = i
    return out


def find_sections(chroma, loudness, beats, meter, down, duration):
    starts = list(range(down, len(beats), meter))
    if len(starts) < 12:
        return [{"label": "A", "start": 0.0, "end": duration}]
    ends = starts[1:] + [len(beats)]
    loud = loudness / (loudness.max(1, keepdims=True) + 1e-9)
    bars = np.array([np.concatenate([unit(chroma[:, a:b].mean(1)), 0.8 * loud[:, a:b].mean(1)])
                     for a, b in zip(starts, ends)]).T
    centred = unit(bars - bars.mean(1, keepdims=True))
    sim = centred.T @ centred
    k, n = 4, len(starts)
    novelty = np.zeros(n)
    for i in range(2, n - 1):
        a, b = max(i - k, 0), min(i + k, n)
        novelty[i] = (sim[a:i, a:i].mean() + sim[i:b, i:b].mean()) / 2 - sim[a:i, i:b].mean()
    cuts = [0]
    floor = novelty.mean() + 0.35 * novelty.std()
    for i in range(2, n - 1):
        window = novelty[max(i - 3, 0):i + 4]
        if novelty[i] == window.max() and novelty[i] > floor and i - cuts[-1] >= 4:
            # Phrases usually run in fours, so a cut one bar off is pulled into line.
            off = (i - cuts[-1] + 1) % 4 - 1
            cuts.append(i - off if abs(off) == 1 and i - off < n else i)
    cuts.append(n)

    groups, sections = [], []
    for a, b in zip(cuts[:-1], cuts[1:]):
        mean = unit(centred[:, a:b].mean(1))
        sims = [float(mean @ g) for g in groups]
        if sims and max(sims) > 0.6:
            g = int(np.argmax(sims))
        else:
            groups.append(mean)
            g = len(groups) - 1
        end = float(beats[starts[b]]) if b < n else duration
        label = chr(65 + g % 26)
        if sections and (sections[-1]["label"] == label or b - a < 3):
            sections[-1]["end"] = end  # A repeat, or a stray bar or two at the end.
        else:
            sections.append({"label": label, "start": float(beats[starts[a]]) if a else 0.0, "end": end})
    return sections


def spectral_peaks(mag, thirds=0.35):
    """Drops bins that are not local peaks, and peaks explained by a louder note below.

    The overtones that matter for harmony are the fifth (+19) and the third (+28).
    """
    padded = np.pad(mag, ((1, 1), (0, 0)))
    keep = np.where((mag >= padded[:-2]) & (mag >= padded[2:]), mag, 0)
    out = keep.copy()
    for interval, share in ((19, 0.4), (28, thirds)):
        out[interval:] = np.maximum(out[interval:] - share * keep[:-interval], 0)
    return out


def note_map(cqt):
    """Keeps local peaks and removes overtones, leaving roughly the notes played."""
    mag = cqt / (np.percentile(cqt, 99.7) + 1e-9)
    padded = np.pad(mag, ((1, 1), (0, 0)))
    keep = np.where((mag >= padded[:-2]) & (mag >= padded[2:]), mag, 0)
    for interval, share in ((12, 0.55), (19, 0.6), (24, 0.5), (28, 0.5)):
        keep[interval:] = np.where(keep[interval:] < share * mag[:-interval], 0, keep[interval:])
    keep[keep < np.maximum(0.12, 0.25 * mag.max(0))] = 0
    return (np.clip(keep, 0, 1) ** 0.6 * 255).astype(np.uint8)


def analyse(stems, sr, progress):
    mono = {k: librosa.resample(v.mean(0), orig_sr=sr, target_sr=SR) for k, v in stems.items()}
    mix = sum(mono.values())
    duration = mix.size / SR
    progress(0.1)

    beats, bpm = track_beats(mono["drums"], mix, duration)
    progress(0.2)

    pitched = mono["guitar"] + mono["piano"] + mono["other"] + mono["bass"]
    # An a cappella track has nothing else to read chords from.
    if np.sqrt(np.mean(pitched**2)) < 0.05 * np.sqrt(np.mean(mix**2)):
        pitched = pitched + mono["vocals"]
    tuning = float(librosa.estimate_tuning(y=pitched, sr=SR))

    full_scale = np.sqrt(np.mean(mix**2)) + 1e-9
    maps, cqts = [], {}
    for i, name in enumerate(NOTE_STEMS):
        cqts[name] = np.abs(librosa.cqt(mono[name], sr=SR, hop_length=HOP, fmin=librosa.note_to_hz("C1"),
                                        n_bins=NOTE_BINS, tuning=tuning)).astype(np.float32)
        silent = np.sqrt(np.mean(mono[name] ** 2)) < 0.03 * full_scale
        maps.append(np.zeros(cqts[name].shape, np.uint8) if silent else note_map(cqts[name]))
        progress(0.25 + 0.1 * i)

    frames = np.clip(librosa.time_to_frames(np.append(beats, duration), sr=SR, hop_length=HOP), 0, None)

    def per_beat(x):
        last = x.shape[1]
        return np.stack([np.median(x[:, min(a, last - 1):max(min(b, last), min(a, last - 1) + 1)], axis=1)
                         for a, b in zip(frames[:-1], frames[1:])], axis=1)

    fold = np.tile(np.eye(12), 7)
    raw = np.abs(librosa.cqt(pitched, sr=SR, hop_length=HOP, fmin=librosa.note_to_hz("C1"),
                             n_bins=NOTE_BINS, tuning=tuning))
    # Only spectral peaks count: each note also bleeds into the semitones beside it,
    # which would otherwise read as extra chord tones. The square root stops one loud
    # note from hiding the rest of the chord.
    treble = np.sqrt(spectral_peaks(raw))[12:72]
    chroma = per_beat(np.tile(np.eye(12), 5) @ treble)
    bass = per_beat(fold[:, :36] @ cqts["bass"][:36])
    if np.sqrt(np.mean(mono["bass"] ** 2)) < 0.03 * full_scale:
        bass = per_beat(fold[:, :36] @ raw[:36])
    progress(0.8)

    rms = np.stack([librosa.feature.rms(y=mono[k], frame_length=2048, hop_length=HOP)[0] for k in stems])
    loudness = per_beat(rms)
    energy = per_beat(librosa.feature.rms(y=pitched, frame_length=2048, hop_length=HOP))[0]
    energy = energy / (np.percentile(energy, 95) + 1e-9)

    low = librosa.onset.onset_strength(y=mono["drums"] + mono["bass"], sr=SR, hop_length=HOP, fmax=150, n_mels=16)
    low_onset = np.array([low[max(f - 1, 0):f + 3].max(initial=0) for f in frames[:-1]])
    key = find_key((unit(chroma) * np.minimum(energy, 1)).sum(1))
    chords = find_chords(chroma, bass, energy, key)
    meter, down = find_meter(unit(chroma), chords, low_onset)
    chords = find_chords(chroma, bass, energy, key, (meter, down))
    sections = find_sections(chroma, loudness, beats, meter, down, duration)
    progress(0.95)

    flats = uses_flats(*key)
    result = {
        "duration": duration,
        "bpm": round(float(bpm), 1),
        "meter": meter,
        "downbeat": down,
        "tuningCents": round(tuning * 100),
        "key": {"root": key[0], "mode": key[1], "flats": flats,
                "name": f"{(FLATS if flats else SHARPS)[key[0]]} {key[1]}"},
        "beats": [round(float(b), 3) for b in beats],
        "chords": chords,
        "sections": sections,
        "notes": {"stems": NOTE_STEMS, "bins": NOTE_BINS, "frames": int(maps[0].shape[1]), "fps": SR / HOP},
    }
    # Layout: stem, then frame, then pitch, so one moment is one contiguous slice.
    return result, np.stack([m.T for m in maps])
