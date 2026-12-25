"use client";

import { useRef } from "react";
import { MAX_LEVEL, type Levels } from "@/lib/engine";
import { STEMS, STEM_INFO, type Stem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useFrame } from "./use-frame";

const LIGHTS = [78, 108, 138, 168];
const angleOf = (i: number) => -90 + i * 60;
const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  // Rounded so server and browser markup match exactly.
  return [Math.round(Math.cos(a) * r * 100) / 100, Math.round(Math.sin(a) * r * 100) / 100];
};

function Body({ children }: { children: React.ReactNode }) {
  return (
    <>
      <defs>
        <radialGradient id="puck-body" cx="38%" cy="28%" r="80%">
          <stop offset="0" stopColor="var(--putty-light)" />
          <stop offset="0.55" stopColor="var(--putty)" />
          <stop offset="1" stopColor="var(--putty-dark)" />
        </radialGradient>
        <radialGradient id="puck-dish" cx="60%" cy="70%" r="75%">
          <stop offset="0" stopColor="var(--putty-light)" />
          <stop offset="1" stopColor="var(--putty-dark)" />
        </radialGradient>
        <filter id="puck-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="16" stdDeviation="14" floodColor="oklch(0.35 0.03 50)" floodOpacity="0.32" />
        </filter>
        <filter id="led-glow" x="-150%" y="-150%" width="400%" height="400%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <circle r="206" fill="url(#puck-body)" filter="url(#puck-shadow)" />
      {children}
    </>
  );
}

function Groove({ angle }: { angle: number }) {
  const [x1, y1] = at(angle, LIGHTS[0] - 4);
  const [x2, y2] = at(angle, LIGHTS[3] + 4);
  return (
    <>
      <line x1={x1} y1={y1 + 1.5} x2={x2} y2={y2 + 1.5} stroke="var(--putty-light)" strokeWidth="35" strokeLinecap="round" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--putty-dark)" strokeWidth="33" strokeLinecap="round" opacity="0.62" />
    </>
  );
}

function Light({ angle, r, color, lit, ref }: {
  angle: number; r: number; color: string; lit: boolean; ref?: React.Ref<SVGGElement>;
}) {
  const [x, y] = at(angle, r);
  return (
    <>
      <circle cx={x} cy={y} r="5" fill="var(--putty-ink)" opacity="0.35" />
      <g ref={ref} opacity={lit ? 0.9 : 0} className="transition-opacity duration-75">
        <circle cx={x} cy={y} r="14" fill={color} filter="url(#led-glow)" />
        <circle cx={x} cy={y} r="7" fill={color} />
        <circle cx={x} cy={y} r="2.8" fill="oklch(0.98 0.03 80)" opacity="0.85" />
      </g>
    </>
  );
}

type PuckProps = {
  levels: Levels;
  silent: Set<Stem>;
  playing: boolean;
  meter: (stem: Stem) => number;
  onLevel: (stem: Stem, level: number) => void;
  onToggle: () => void;
};

export function Puck({ levels, silent, playing, meter, onLevel, onToggle }: PuckProps) {
  const svg = useRef<SVGSVGElement>(null);
  const lights = useRef(new Map<string, SVGGElement>());

  useFrame(() => {
    for (const stem of STEMS) {
      const loud = meter(stem);
      for (let i = 0; i < MAX_LEVEL; i++) {
        const el = lights.current.get(stem + i);
        if (!el) continue;
        const lit = i < levels[stem];
        el.setAttribute("opacity", String(!lit ? 0 : playing ? 0.5 + 0.5 * Math.min(1, loud * 2.2) : 0.9));
      }
    }
  });

  const levelFromPointer = (e: React.PointerEvent, angle: number) => {
    const box = svg.current!.getBoundingClientRect();
    const scale = 480 / box.width;
    const x = (e.clientX - box.left) * scale - 240;
    const y = (e.clientY - box.top) * scale - 240;
    const [ux, uy] = at(angle, 1);
    return Math.max(0, Math.min(MAX_LEVEL, Math.round((x * ux + y * uy - LIGHTS[0]) / 30 + 1)));
  };

  return (
    <svg ref={svg} viewBox="-240 -240 480 480" className="w-full touch-manipulation overflow-visible select-none" role="group" aria-label="Stem mixer">
      <Body>
        {STEMS.map((stem, i) => {
          const angle = angleOf(i);
          const { name, color } = STEM_INFO[stem];
          const off = silent.has(stem);
          const [lx, ly] = at(angle, 224);
          const [hx1, hy1] = at(angle, 56);
          const [hx2, hy2] = at(angle, 188);
          return (
            <g key={stem}>
              <g
                role="slider"
                tabIndex={off ? -1 : 0}
                aria-label={name}
                aria-disabled={off}
                aria-valuemin={0}
                aria-valuemax={MAX_LEVEL}
                aria-valuenow={off ? 0 : levels[stem]}
                aria-valuetext={off ? "Not in this song" : levels[stem] === 0 ? "Off" : `${levels[stem]} of ${MAX_LEVEL}`}
                className={off ? "opacity-45" : "group cursor-pointer touch-none outline-none"}
                onPointerDown={(e) => {
                  if (off) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const level = levelFromPointer(e, angle);
                  // Tapping the only lit light turns the stem off.
                  onLevel(stem, level === 1 && levels[stem] === 1 ? 0 : level);
                }}
                onPointerMove={(e) => {
                  if (!off && e.buttons && (Math.abs(e.movementX) > 0 || Math.abs(e.movementY) > 0)) {
                    onLevel(stem, levelFromPointer(e, angle));
                  }
                }}
                onKeyDown={(e) => {
                  const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
                  const next =
                    e.key === "Home" ? 0 : e.key === "End" ? MAX_LEVEL : step ? levels[stem] + step : null;
                  if (next === null || off) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onLevel(stem, Math.max(0, Math.min(MAX_LEVEL, next)));
                }}
              >
                <Groove angle={angle} />
                {!off &&
                  LIGHTS.map((r, l) => (
                    <Light
                      key={r}
                      angle={angle}
                      r={r}
                      color={color}
                      lit={l < levels[stem]}
                      ref={(el) => {
                        if (el) lights.current.set(stem + l, el);
                        return () => void lights.current.delete(stem + l);
                      }}
                    />
                  ))}
                <line x1={hx1} y1={hy1} x2={hx2} y2={hy2} stroke="transparent" strokeWidth="52" strokeLinecap="round" />
                <line
                  x1={at(angle, 74)[0]} y1={at(angle, 74)[1]} x2={at(angle, 172)[0]} y2={at(angle, 172)[1]}
                  stroke="var(--foreground)" strokeWidth="42" strokeLinecap="round" opacity="0"
                  className="pointer-events-none group-focus-visible:opacity-20"
                />
              </g>
              <text
                x={lx} y={ly} textAnchor="middle" dominantBaseline="central"
                transform={`rotate(${angle > 0 && angle < 180 ? angle - 90 : angle + 90} ${lx} ${ly})`}
                className="pointer-events-none text-[15px] font-semibold"
                fill={off || levels[stem] === 0 ? "var(--muted-foreground)" : "var(--foreground)"}
              >
                {name}
              </text>
            </g>
          );
        })}
        <g
          role="button"
          tabIndex={0}
          aria-label={playing ? "Pause" : "Play"}
          className="group cursor-pointer outline-none"
          onClick={onToggle}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            onToggle();
          }}
        >
          <circle r="42" fill="url(#puck-dish)" stroke="var(--putty-dark)" strokeWidth="1.5" />
          <circle r="46" fill="none" stroke="var(--foreground)" strokeWidth="3" className="opacity-0 group-focus-visible:opacity-60" />
          <g fill="var(--putty-ink)">
            {playing ? (
              <>
                <rect x="-11" y="-13" width="8" height="26" rx="2.5" />
                <rect x="3" y="-13" width="8" height="26" rx="2.5" />
              </>
            ) : (
              <path d="M-9 -14 L15 0 L-9 14 Z" strokeLinejoin="round" stroke="var(--putty-ink)" strokeWidth="4" />
            )}
          </g>
        </g>
      </Body>
    </svg>
  );
}

/** The same object at rest or at work: its lights fill up as a song is processed. */
export function ProgressPuck({ progress, className }: { progress: number | null; className?: string }) {
  const total = STEMS.length * LIGHTS.length;
  return (
    <svg viewBox="-240 -240 480 480" className={cn("overflow-visible", className)} aria-hidden="true">
      <Body>
        {STEMS.map((stem, i) => (
          <g key={stem}>
            <Groove angle={angleOf(i)} />
            {LIGHTS.map((r, l) => (
              <Light
                key={r}
                angle={angleOf(i)}
                r={r}
                color={STEM_INFO[stem].color}
                lit={progress === null ? l < [3, 4, 2, 3, 1, 2][i] : (i * LIGHTS.length + l + 0.5) / total < progress}
              />
            ))}
          </g>
        ))}
        <circle r="42" fill="url(#puck-dish)" stroke="var(--putty-dark)" strokeWidth="1.5" />
      </Body>
    </svg>
  );
}
