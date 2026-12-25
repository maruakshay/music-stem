"use client";

import { Download } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Loop, StemEngine, Levels } from "@/lib/engine";
import { clock } from "@/lib/music";
import { STEMS, STEM_INFO, type Analysis, type Stem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./ui/button";
import { useFrame } from "./use-frame";

const ROW = "grid grid-cols-[4.5rem_1fr_4.25rem] items-center gap-x-3 sm:grid-cols-[5.5rem_1fr_4.5rem]";

function Wave({ peaks, color }: { peaks: number[]; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const top = Math.max(...peaks, 0.05);
    const draw = () => {
      const dpr = devicePixelRatio || 1;
      const { width, height } = el.getBoundingClientRect();
      el.width = width * dpr;
      el.height = height * dpr;
      const g = el.getContext("2d")!;
      g.scale(dpr, dpr);
      g.fillStyle = getComputedStyle(el).color;
      const bars = Math.floor(width / 3);
      for (let i = 0; i < bars; i++) {
        const a = Math.floor((i / bars) * peaks.length);
        const b = Math.max(a + 1, Math.floor(((i + 1) / bars) * peaks.length));
        const h = Math.max(1, (Math.max(...peaks.slice(a, b)) / top) * (height - 4));
        g.fillRect(i * 3, (height - h) / 2, 2, h);
      }
    };
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [peaks]);
  return <canvas ref={canvas} className="block h-11 w-full" style={{ color }} />;
}

type LanesProps = {
  id: string;
  analysis: Analysis;
  engine: StemEngine;
  heard: Levels;
  solo: Stem | null;
  silent: Set<Stem>;
  loop: Loop | null;
  onSolo: (stem: Stem) => void;
};

export function Lanes({ id, analysis, engine, heard, solo, silent, loop, onSolo }: LanesProps) {
  const head = useRef<HTMLDivElement>(null);
  const { duration, sections, stems } = analysis;
  const percent = (t: number) => `${(t / duration) * 100}%`;

  useFrame(() => {
    if (head.current) head.current.style.transform = `translateX(${(engine.position / duration) * 100}%)`;
  });

  const seek = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    engine.seek(((e.clientX - box.left) / box.width) * duration);
  };

  return (
    <div className="relative">
      <div className={ROW}>
        <span className="text-sm text-muted-foreground">Sections</span>
        <div className="relative h-7">
          {sections.map((s) => (
            <button
              key={s.start}
              onClick={() => engine.seek(s.start)}
              aria-label={`Go to section ${s.label} at ${clock(s.start)}`}
              className="absolute inset-y-0 overflow-hidden rounded-md bg-secondary pl-2 text-left text-sm font-semibold hover:bg-putty focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring"
              style={{ left: percent(s.start), width: `calc(${percent(s.end - s.start)} - 2px)` }}
            >
              {(s.end - s.start) / duration > 0.03 && s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2">
        {STEMS.map((stem) => {
          const { name, color } = STEM_INFO[stem];
          const absent = silent.has(stem);
          const audible = heard[stem] > 0;
          return (
            <div key={stem} className={cn(ROW, "py-0.5")}>
              <span className={cn("flex items-center gap-2 text-sm font-semibold", (absent || !audible) && "text-muted-foreground")}>
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: absent ? "var(--input)" : color }} />
                {name}
              </span>
              {absent ? (
                <p className="flex h-11 items-center pl-2 text-sm text-muted-foreground">Not in this song</p>
              ) : (
                <div onPointerDown={seek} className={cn("cursor-pointer transition-opacity", !audible && "opacity-25")}>
                  <Wave peaks={stems[stem].peaks} color={color} />
                </div>
              )}
              {!absent && (
                <div className="flex justify-end gap-1">
                  <button
                    onClick={() => onSolo(stem)}
                    aria-pressed={solo === stem}
                    className={cn(buttonVariants({ variant: solo === stem ? "default" : "ghost", size: "sm" }), "px-2")}
                  >
                    Solo
                  </button>
                  <a
                    href={`/api/tracks/${id}/files/${stem}?save`}
                    download
                    title={`Save ${name.toLowerCase()} as WAV`}
                    aria-label={`Save ${name.toLowerCase()} as WAV`}
                    className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                  >
                    <Download />
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className={cn(ROW, "pointer-events-none absolute inset-0 items-stretch!")} aria-hidden="true">
        <span />
        <div className="relative overflow-hidden">
          {loop && (
            <div
              className="absolute inset-y-0 rounded-md bg-putty/30 ring-1 ring-putty-dark/60 ring-inset"
              style={{ left: percent(loop.start), width: percent(loop.end - loop.start) }}
            />
          )}
          <div ref={head} className="absolute inset-0">
            <div className="h-full w-0.5 rounded-full bg-foreground" />
          </div>
        </div>
        <span />
      </div>
    </div>
  );
}
