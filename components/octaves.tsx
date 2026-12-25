"use client";

import { useRef } from "react";
import { OCTAVES, type Levels, type StemEngine } from "@/lib/engine";
import { STEM_INFO, type Analysis } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { useFrame } from "./use-frame";

const RANGES = ["Sub", "Bass", "Low mid", "Middle", "Upper mid", "High", "Air"];
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK = [
  [1, 1],
  [3, 2],
  [6, 4],
  [8, 5],
  [10, 6],
];

type OctavesProps = {
  analysis: Analysis;
  notes: Uint8Array;
  engine: StemEngine;
  heard: Levels;
  on: boolean[];
  onChange: (on: boolean[]) => void;
};

export function Octaves({ analysis, notes, engine, heard, on, onChange }: OctavesProps) {
  const keys = useRef(new Map<number, HTMLElement>());
  const last = useRef("");
  const all = on.every(Boolean);
  const { stems, bins, frames, fps } = analysis.notes;

  useFrame(() => {
    const frame = Math.min(frames - 1, Math.floor(engine.position * fps));
    const state = `${frame}${engine.playing}${on}${stems.map((s) => heard[s])}`;
    if (state === last.current) return;
    last.current = state;
    for (let k = 0; k < bins; k++) {
      let strength = 0;
      let color = "";
      if (engine.playing && on[Math.floor(k / 12)]) {
        stems.forEach((stem, s) => {
          const v = heard[stem] ? notes[(s * frames + frame) * bins + k] : 0;
          if (v > strength) {
            strength = v;
            color = STEM_INFO[stem].color;
          }
        });
      }
      const el = keys.current.get(k);
      if (el) el.style.background = strength ? `color-mix(in oklch, ${color} ${40 + (strength / 255) * 60}%, white)` : "";
    }
  });

  const press = (i: number) => {
    if (all) return onChange(on.map((_, o) => o === i));
    const next = on.map((v, o) => (o === i ? !v : v));
    onChange(next.some(Boolean) ? next : next.map(() => true));
  };

  const keyRef = (k: number) => (el: HTMLElement | null) => {
    if (el) keys.current.set(k, el);
    return () => void keys.current.delete(k);
  };

  return (
    <div>
      <div className="mb-3 flex min-h-8 items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          {all
            ? "Tap an octave to hear only that one. Keys light up with the notes being played."
            : "Tap more octaves to add them back."}
        </p>
        {!all && (
          <Button variant="outline" onClick={() => onChange(on.map(() => true))}>
            All octaves
          </Button>
        )}
      </div>
      <div className="grid grid-cols-7">
        {Array.from({ length: OCTAVES }, (_, o) => (
          <div key={o} className={cn("transition-opacity", !on[o] && "opacity-35")}>
            <div className="relative flex h-24 sm:h-28" aria-hidden="true">
              {WHITE.map((n) => (
                <div
                  key={n}
                  ref={keyRef(o * 12 + n)}
                  className="flex-1 rounded-b-[3px] border-r border-b-2 border-input/70 bg-popover"
                />
              ))}
              {BLACK.map(([n, slot]) => (
                <div
                  key={n}
                  ref={keyRef(o * 12 + n)}
                  className="absolute top-0 h-[60%] w-[8.6%] -translate-x-1/2 rounded-b-[3px] bg-foreground"
                  style={{ left: `${(slot / 7) * 100}%` }}
                />
              ))}
            </div>
            <button
              onClick={() => press(o)}
              aria-pressed={on[o] && !all}
              aria-label={`Octave ${o + 1}, ${RANGES[o]}`}
              className={cn(
                "mt-1.5 w-[calc(100%-3px)] rounded-md py-1.5 text-center hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring",
                on[o] && !all && "bg-putty hover:bg-putty",
              )}
            >
              <span className="block text-base font-semibold tabular-nums">C{o + 1}</span>
              <span className="hidden text-xs sm:block">{RANGES[o]}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
