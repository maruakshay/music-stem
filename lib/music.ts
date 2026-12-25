import type { Analysis, Chord, Section } from "./types";

const SHARPS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const INTERVALS: Record<string, number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
};
export const QUALITY_NAME: Record<string, string> = {
  "": "major",
  m: "minor",
  "7": "seventh",
  maj7: "major seventh",
  m7: "minor seventh",
  sus4: "suspended fourth",
  dim: "diminished",
};

const wrap = (n: number) => ((n % 12) + 12) % 12;

/** Note names spelled for the song's key after transposing. */
export function speller(key: Analysis["key"], transpose = 0) {
  const major = wrap(key.root + transpose + (key.mode === "minor" ? 3 : 0));
  const names = [5, 10, 3, 8, 1].includes(major) ? FLATS : SHARPS;
  const note = (n: number) => names[wrap(n + transpose)];
  return {
    note,
    key: `${note(key.root)} ${key.mode}`,
    chord: (c: Chord) => note(c.root) + c.quality + (c.bass === null ? "" : `/${note(c.bass)}`),
    tones: (c: Chord) => INTERVALS[c.quality].map((i) => note(c.root + i)),
  };
}

export const sameChord = (a: Chord | null, b: Chord | null) =>
  a === b || (!!a && !!b && a.root === b.root && a.quality === b.quality && a.bass === b.bass);

export type Bar = {
  number: number;
  start: number;
  end: number;
  /** One entry per beat; `show` marks the beats where a chord name is written. */
  beats: { chord: Chord | null; show: boolean }[];
};

export function toBars(a: Analysis, meter: number, downbeat: number): Bar[] {
  const bars: Bar[] = [];
  // Beats before the first full bar become a short pickup bar, numbered 0.
  for (let i = downbeat > 0 ? downbeat - meter : 0; i < a.beats.length; i += meter) {
    const from = Math.max(i, 0);
    const to = Math.min(i + meter, a.beats.length);
    bars.push({
      number: downbeat > 0 ? bars.length : bars.length + 1,
      start: a.beats[from],
      end: a.beats[to] ?? a.duration,
      beats: a.chords.slice(from, to).map((chord, b, all) => ({
        chord,
        show: !!chord && (b === 0 || !sameChord(chord, all[b - 1])),
      })),
    });
  }
  return bars;
}

export function bySection(bars: Bar[], sections: Section[]) {
  const groups = sections.map((section) => ({ section, bars: [] as Bar[] }));
  for (const bar of bars) {
    const middle = (bar.start + bar.end) / 2;
    (groups.find((g) => middle < g.section.end) ?? groups[groups.length - 1]).bars.push(bar);
  }
  return groups.filter((g) => g.bars.length > 0);
}

/** Index of the last item starting at or before `t`; 0 if none. */
export function indexAt(starts: number[], t: number) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= t + 0.01) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function clock(t: number) {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function sheetText(
  title: string,
  groups: ReturnType<typeof bySection>,
  spell: ReturnType<typeof speller>,
  bpm: number,
) {
  const body = groups.map(({ section, bars }) => {
    const cells = bars.map((b) => b.beats.filter((x) => x.show).map((x) => spell.chord(x.chord!)).join(" ") || "N.C.");
    const lines = [];
    for (let i = 0; i < cells.length; i += 4) lines.push(`| ${cells.slice(i, i + 4).join(" | ")} |`);
    return `[${section.label}]\n${lines.join("\n")}`;
  });
  return `${title}\nKey: ${spell.key}   Tempo: ${Math.round(bpm)} BPM\n\n${body.join("\n\n")}\n`;
}
