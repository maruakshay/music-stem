"use client";

import { Download, Loader2, Pause, Play } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { MAX_LEVEL, OCTAVES, StemEngine, type Levels, type Loop } from "@/lib/engine";
import { bySection, clock, indexAt, QUALITY_NAME, sameChord, speller, toBars } from "@/lib/music";
import { SILENT_DB, STEMS, type Analysis, type Chord, type Stem, type Track } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ChordSheet } from "./chord-sheet";
import { Lanes } from "./lanes";
import { Octaves } from "./octaves";
import { ProgressPuck, Puck } from "./puck";
import { Button, buttonVariants } from "./ui/button";
import { useFrame } from "./use-frame";

type Loaded = { analysis: Analysis; notes: Uint8Array; engine: StemEngine };

const level = (f: (s: Stem) => number) => Object.fromEntries(STEMS.map((s) => [s, f(s)])) as Levels;
const FULL = level(() => MAX_LEVEL);
const MIXES: { name: string; levels: Levels }[] = [
  { name: "Full song", levels: FULL },
  { name: "No vocals", levels: level((s) => (s === "vocals" ? 0 : MAX_LEVEL)) },
  { name: "Only vocals", levels: level((s) => (s === "vocals" ? MAX_LEVEL : 0)) },
];

export function Player({ track }: { track: Track }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let engine: StemEngine | undefined;
    (async () => {
      const file = async (name: string) => {
        const r = await fetch(`/api/tracks/${track.id}/files/${name}`, { signal: abort.signal });
        if (!r.ok) throw new Error(name);
        return r;
      };
      const [analysis, notes] = await Promise.all([
        file("analysis.json").then((r) => r.json() as Promise<Analysis>),
        file("notes.bin").then(async (r) => new Uint8Array(await r.arrayBuffer())),
      ]);
      if (abort.signal.aborted) return;
      engine = new StemEngine(analysis.duration);
      await engine.load(track.id, analysis, abort.signal, setProgress);
      if (!abort.signal.aborted) setLoaded({ analysis, notes, engine });
    })().catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => {
      abort.abort();
      engine?.dispose();
    };
  }, [track.id]);

  if (error) {
    return <p className="py-24 text-center">The stems could not be loaded. Reload the page to try again.</p>;
  }
  if (!loaded) {
    return (
      <div className="flex flex-col items-center gap-4 py-10" role="status">
        <ProgressPuck progress={progress} className="w-full max-w-sm" />
        <p>Loading stems</p>
      </div>
    );
  }
  return <Deck track={track} {...loaded} />;
}

function Deck({ track, analysis, notes, engine }: { track: Track } & Loaded) {
  const [playing, setPlaying] = useState(false);
  const [levels, setLevels] = useState<Levels>(FULL);
  const [solo, setSolo] = useState<Stem | null>(null);
  const [octaves, setOctaves] = useState<boolean[]>(() => Array(OCTAVES).fill(true));
  const [loopBars, setLoopBars] = useState(0);
  const [loop, setLoop] = useState<Loop | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [grid, setGrid] = useState({ meter: analysis.meter, downbeat: analysis.downbeat });
  const [saving, setSaving] = useState<"idle" | "busy" | "failed">("idle");

  const silent = useMemo(() => new Set(STEMS.filter((s) => analysis.stems[s].db <= SILENT_DB)), [analysis]);
  const heard = useMemo(() => (solo ? level((s) => (s === solo ? Math.max(levels[s], 1) : 0)) : levels), [levels, solo]);
  const bars = useMemo(() => toBars(analysis, grid.meter, grid.downbeat), [analysis, grid]);
  const groups = useMemo(() => bySection(bars, analysis.sections), [bars, analysis]);
  const spell = useMemo(() => speller(analysis.key, transpose), [analysis, transpose]);

  useEffect(() => {
    engine.listen(setPlaying);
  }, [engine]);
  useEffect(() => engine.setLevels(heard), [engine, heard]);
  useEffect(() => engine.setOctaves(octaves), [engine, octaves]);

  const toggle = () => (engine.playing ? engine.pause() : void engine.play());

  const chooseLoop = (count: number) => {
    const n = count === loopBars ? 0 : count;
    const first = indexAt(bars.map((b) => b.start), engine.position);
    const last = Math.min(first + n, bars.length) - 1;
    const next = n ? { start: bars[first].start, end: bars[last].end } : null;
    setLoopBars(n);
    setLoop(next);
    engine.setLoop(next);
  };

  const changeLevel = (stem: Stem, value: number) => {
    if (solo && solo !== stem) setSolo(null);
    setLevels((l) => (l[stem] === value ? l : { ...l, [stem]: value }));
  };

  const saveMix = async () => {
    setSaving("busy");
    try {
      const url = URL.createObjectURL(await engine.render());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${track.title} (${loop ? "loop" : "mix"}).wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSaving("idle");
    } catch {
      setSaving("failed");
    }
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest("input, textarea, a, button, [role=slider], [role=button]") && e.key === " ") return;
    const starts = bars.map((b) => b.start);
    const i = indexAt(starts, engine.position);
    if (e.key === " ") toggle();
    else if (e.key === "ArrowRight") engine.seek(starts[Math.min(i + 1, starts.length - 1)]);
    else if (e.key === "ArrowLeft") engine.seek(starts[Math.max(engine.position - starts[i] > 0.6 ? i : i - 1, 0)]);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const activeMix = MIXES.find((m) => STEMS.every((s) => silent.has(s) || m.levels[s] === heard[s]));

  return (
    <>
      <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] print:block">
        <div className="mx-auto w-full max-w-sm lg:sticky lg:top-6 lg:self-start print:hidden">
          <Puck
            levels={heard}
            silent={silent}
            playing={playing}
            meter={(s) => engine.meter(s)}
            onLevel={changeLevel}
            onToggle={toggle}
          />
          <NowChord analysis={analysis} engine={engine} spell={spell} />
        </div>

        <div className="min-w-0 space-y-14">
          <section className="print:hidden" aria-label="Stems">
            <div className="mb-5 flex flex-wrap items-center gap-2">
              {MIXES.map((m) => (
                <Button
                  key={m.name}
                  variant={activeMix === m ? "default" : "outline"}
                  aria-pressed={activeMix === m}
                  disabled={m.name === "Only vocals" && silent.has("vocals")}
                  onClick={() => {
                    setSolo(null);
                    setLevels(m.levels);
                  }}
                >
                  {m.name}
                </Button>
              ))}
              <a
                href={`/api/tracks/${track.id}/files/instrumental?save`}
                download
                className={cn(buttonVariants({ variant: "outline" }), "sm:ml-auto")}
              >
                <Download />
                Save without vocals
              </a>
            </div>
            <Lanes
              id={track.id}
              analysis={analysis}
              engine={engine}
              heard={heard}
              solo={solo}
              silent={silent}
              loop={loop}
              onSolo={(s) => setSolo(solo === s ? null : s)}
            />
          </section>

          <section className="print:hidden">
            <h2 className="text-xl font-bold">Octaves</h2>
            <Octaves analysis={analysis} notes={notes} engine={engine} heard={heard} on={octaves} onChange={setOctaves} />
          </section>

          <section>
            <h2 className="mb-4 text-xl font-bold print:hidden">Chord sheet</h2>
            <ChordSheet
              track={track}
              bpm={analysis.bpm}
              bars={bars}
              groups={groups}
              spell={spell}
              engine={engine}
              meter={grid.meter}
              transpose={transpose}
              onTranspose={setTranspose}
              onMeter={(meter) => setGrid((g) => ({ meter, downbeat: g.downbeat % meter }))}
              onShift={() => setGrid((g) => ({ ...g, downbeat: (g.downbeat + 1) % g.meter }))}
            />
          </section>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:gap-6 sm:px-8">
          <Button size="icon-lg" className="rounded-full" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </Button>
          <Clock engine={engine} duration={analysis.duration} />
          <div className="flex items-center gap-1" role="group" aria-label="Loop length in bars">
            <span className="mr-1 hidden text-sm text-muted-foreground sm:inline">Loop bars</span>
            {[1, 2, 4, 8].map((n) => (
              <Button
                key={n}
                variant={loopBars === n ? "default" : "ghost"}
                size="icon"
                aria-pressed={loopBars === n}
                aria-label={`Loop ${n} ${n === 1 ? "bar" : "bars"}`}
                onClick={() => chooseLoop(n)}
              >
                {n}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-3">
            {saving === "failed" && <span className="hidden text-sm text-destructive sm:inline">Could not save. Try a loop.</span>}
            <Button
              onClick={saveMix}
              disabled={saving === "busy"}
              title="Saves what you hear now: sliders, octaves and loop"
              aria-label={loop ? "Save loop" : "Save this mix"}
            >
              {saving === "busy" ? <Loader2 className="animate-spin" /> : <Download />}
              <span className="hidden sm:inline">{loop ? "Save loop" : "Save this mix"}</span>
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

function Clock({ engine, duration }: { engine: StemEngine; duration: number }) {
  const el = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const text = clock(engine.position);
    if (el.current && el.current.textContent !== text) el.current.textContent = text;
  });
  return (
    <span className="text-sm whitespace-nowrap tabular-nums">
      <span ref={el} className="font-semibold">0:00</span>
      <span className="hidden text-muted-foreground sm:inline"> / {clock(duration)}</span>
    </span>
  );
}

function NowChord({ analysis, engine, spell }: { analysis: Analysis; engine: StemEngine; spell: ReturnType<typeof speller> }) {
  const [beat, setBeat] = useState(0);
  useFrame(() => setBeat(indexAt(analysis.beats, engine.position)));

  const now = analysis.chords[beat];
  const next: Chord | null | undefined = analysis.chords.slice(beat).find((c) => c && !sameChord(c, now));
  return (
    <div className="mt-2 flex items-end justify-between gap-4 px-3">
      <div>
        <p className="text-5xl font-bold tracking-tight">{now ? spell.chord(now) : "N.C."}</p>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {now ? `${spell.tones(now).join(" ")}, ${QUALITY_NAME[now.quality]}` : "No chord here"}
        </p>
      </div>
      {next && (
        <p className="pb-0.5 text-right text-sm text-muted-foreground">
          Next
          <span className="block text-2xl font-semibold text-foreground">{spell.chord(next)}</span>
        </p>
      )}
    </div>
  );
}
