"use client";

import { Check, Copy, Minus, Plus, Printer } from "lucide-react";
import { useRef, useState } from "react";
import type { StemEngine } from "@/lib/engine";
import { clock, indexAt, sheetText, type Bar, type bySection, type speller } from "@/lib/music";
import type { Track } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { useFrame } from "./use-frame";

type ChordSheetProps = {
  track: Track;
  bpm: number;
  bars: Bar[];
  groups: ReturnType<typeof bySection>;
  spell: ReturnType<typeof speller>;
  engine: StemEngine;
  meter: number;
  transpose: number;
  onTranspose: (n: number) => void;
  onMeter: (m: number) => void;
  onShift: () => void;
};

/** Splits "F♯m7/A" so the root reads first from a distance. */
function ChordName({ name }: { name: string }) {
  const [, root, rest] = name.match(/^([A-G][♯♭]?)(.*)$/) ?? [null, name, ""];
  return (
    <span className="whitespace-nowrap">
      <span className="text-xl font-bold sm:text-2xl">{root}</span>
      <span className="text-sm font-medium sm:text-base">{rest}</span>
    </span>
  );
}

export function ChordSheet(props: ChordSheetProps) {
  const { track, bpm, bars, groups, spell, engine, meter, transpose, onTranspose, onMeter, onShift } = props;
  const cells = useRef(new Map<Bar, HTMLElement>());
  const current = useRef<HTMLElement>(undefined);
  const [copied, setCopied] = useState(false);

  useFrame(() => {
    const el = cells.current.get(bars[indexAt(bars.map((b) => b.start), engine.position)]);
    if (el === current.current) return;
    current.current?.removeAttribute("data-now");
    el?.setAttribute("data-now", "");
    current.current = el;
  });

  const heading = track.artist ? `${track.title}, ${track.artist}` : track.title;
  const copy = async () => {
    await navigator.clipboard.writeText(sheetText(heading, groups, spell, bpm));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div>
      <div className="hidden print:mb-6 print:block">
        <p className="text-2xl font-bold">{track.title}</p>
        <p>{[track.artist, spell.key, `${Math.round(bpm)} BPM`, `${meter}/4`].filter(Boolean).join(", ")}</p>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 print:hidden">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Down a semitone" onClick={() => onTranspose(transpose - 1)} disabled={transpose <= -11}>
            <Minus />
          </Button>
          <span className="min-w-28 text-center text-sm font-semibold tabular-nums" aria-live="polite">
            {spell.key}
            {transpose !== 0 && <span className="font-normal text-muted-foreground"> ({transpose > 0 ? "+" : ""}{transpose})</span>}
          </span>
          <Button variant="outline" size="icon" aria-label="Up a semitone" onClick={() => onTranspose(transpose + 1)} disabled={transpose >= 11}>
            <Plus />
          </Button>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Beats per bar">
          {[3, 4].map((m) => (
            <Button key={m} variant={m === meter ? "default" : "outline"} aria-pressed={m === meter} onClick={() => onMeter(m)}>
              {m}/4
            </Button>
          ))}
          <Button variant="ghost" onClick={onShift} title="Use this if the bar lines start on the wrong beat">
            Move bar lines
          </Button>
        </div>
        <div className="flex gap-1 sm:ml-auto">
          <Button variant="outline" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            Print or PDF
          </Button>
        </div>
      </div>

      <div className="space-y-7">
        {groups.map(({ section, bars: list }) => (
          <section key={section.start} className="print:break-inside-avoid">
            <h3 className="mb-1.5 text-sm">
              <span className="font-bold">{section.label}</span>
              <span className="ml-2 text-muted-foreground tabular-nums">{clock(section.start)}</span>
            </h3>
            <div className="grid grid-cols-4 gap-y-1 border-l border-foreground/60">
              {list.map((bar) => (
                <button
                  key={bar.start}
                  ref={(el) => {
                    if (el) cells.current.set(bar, el);
                    return () => void cells.current.delete(bar);
                  }}
                  onClick={() => engine.seek(bar.start)}
                  className={cn(
                    "relative flex h-14 items-center border-r border-foreground/60 px-1.5 text-left hover:bg-secondary sm:h-16 sm:px-3",
                    "focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring data-now:bg-putty print:data-now:bg-transparent",
                  )}
                >
                  <span className="sr-only">Bar {bar.number}: </span>
                  {bar.beats.some((b) => b.show) ? (
                    bar.beats.map((b, i) =>
                      b.show ? (
                        <span
                          key={i}
                          className="shrink-0"
                          style={{ width: `${(spanFrom(bar, i) / bar.beats.length) * 100}%` }}
                        >
                          <ChordName name={spell.chord(b.chord!)} />
                        </span>
                      ) : b.chord === null && (i === 0 || bar.beats[i - 1].chord !== null) ? (
                        <span key={i} className="shrink-0" style={{ width: `${(spanFrom(bar, i) / bar.beats.length) * 100}%` }} />
                      ) : null,
                    )
                  ) : (
                    <span className="text-sm text-muted-foreground">N.C.</span>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Beats until the next written chord or rest in the bar. */
function spanFrom(bar: Bar, i: number) {
  let n = 1;
  while (i + n < bar.beats.length && !bar.beats[i + n].show && (bar.beats[i + n].chord === null) === (bar.beats[i].chord === null)) n++;
  return n;
}
