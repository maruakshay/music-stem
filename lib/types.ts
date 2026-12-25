export const STEMS = ["vocals", "drums", "bass", "guitar", "piano", "other"] as const;
export type Stem = (typeof STEMS)[number];

export const STEM_INFO: Record<Stem, { name: string; color: string }> = {
  vocals: { name: "Vocals", color: "var(--stem-vocals)" },
  drums: { name: "Drums", color: "var(--stem-drums)" },
  bass: { name: "Bass", color: "var(--stem-bass)" },
  guitar: { name: "Guitar", color: "var(--stem-guitar)" },
  piano: { name: "Piano", color: "var(--stem-piano)" },
  other: { name: "Other", color: "var(--stem-other)" },
};

export type Stage = "queued" | "fetch" | "separate" | "save" | "analyse" | "done";

export type Track = {
  id: string;
  title: string;
  artist: string;
  source: "file" | "youtube" | "spotify" | "apple";
  url?: string;
  status: "queued" | "processing" | "ready" | "failed";
  stage: Stage;
  progress: number;
  error?: string | null;
  duration?: number;
  key?: string;
  bpm?: number;
  /** The YouTube recording used for a Spotify or Apple Music link. */
  match?: { title: string; url: string };
  createdAt: number;
};

export type Chord = { root: number; quality: string; bass: number | null };
export type Section = { label: string; start: number; end: number };

export type Analysis = {
  duration: number;
  bpm: number;
  meter: number;
  downbeat: number;
  tuningCents: number;
  key: { root: number; mode: "major" | "minor"; flats: boolean; name: string };
  beats: number[];
  chords: (Chord | null)[];
  sections: Section[];
  notes: { stems: Stem[]; bins: number; frames: number; fps: number };
  stems: Record<Stem, { peaks: number[]; db: number }>;
};

/** Below this level a stem is separation residue, not an instrument in the song. */
export const SILENT_DB = -55;
