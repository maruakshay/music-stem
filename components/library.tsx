"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { clock } from "@/lib/music";
import type { Track } from "@/lib/types";
import { Button } from "./ui/button";

export function Library({ initial }: { initial: Track[] }) {
  const [tracks, setTracks] = useState(initial);
  const [confirming, setConfirming] = useState<string | null>(null);

  const remove = async (id: string) => {
    const res = await fetch(`/api/tracks/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) setTracks((t) => t.filter((x) => x.id !== id));
    setConfirming(null);
  };

  if (!tracks.length) return null;
  return (
    <section className="mt-16">
      <h2 className="text-xl font-bold">Your songs</h2>
      <ul className="mt-3 divide-y border-y">
        {tracks.map((t) => (
          <li key={t.id} className="flex items-center gap-3">
            <Link
              href={`/track/${t.id}`}
              className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 rounded py-3.5 hover:underline focus-visible:outline-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_7rem_5rem_3rem]"
            >
              <span className="truncate">
                <span className="font-semibold">{t.title}</span>
                {t.artist && <span className="text-muted-foreground"> {t.artist}</span>}
              </span>
              {t.status === "ready" ? (
                <>
                  <span className="text-sm">{t.key}</span>
                  <span className="hidden text-sm tabular-nums sm:block">{Math.round(t.bpm ?? 0)} BPM</span>
                  <span className="hidden text-right text-sm tabular-nums sm:block">{clock(t.duration ?? 0)}</span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground sm:col-span-3">
                  {t.status === "failed" ? "Did not finish" : "Working on it"}
                </span>
              )}
            </Link>
            {confirming === t.id ? (
              <span className="flex gap-1">
                <Button variant="destructive" onClick={() => remove(t.id)}>Delete</Button>
                <Button variant="ghost" onClick={() => setConfirming(null)}>Keep</Button>
              </span>
            ) : (
              <Button variant="ghost" size="icon" aria-label={`Delete ${t.title}`} onClick={() => setConfirming(t.id)}>
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
