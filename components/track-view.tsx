"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Stage, Track } from "@/lib/types";
import { Credit } from "./credit";
import { Player } from "./player";
import { ProgressPuck } from "./puck";
import { Button } from "./ui/button";

const STAGES: Record<Stage, { text: string; from: number; share: number }> = {
  queued: { text: "Waiting for the song before it", from: 0, share: 0 },
  fetch: { text: "Getting the audio", from: 0, share: 0.12 },
  separate: { text: "Pulling the instruments apart", from: 0.12, share: 0.68 },
  save: { text: "Saving the stems", from: 0.8, share: 0.08 },
  analyse: { text: "Reading beats, chords and notes", from: 0.88, share: 0.12 },
  done: { text: "Ready", from: 1, share: 0 },
};

export function TrackView({ initial }: { initial: Track }) {
  const [track, setTrack] = useState(initial);
  const [actionError, setActionError] = useState("");
  const router = useRouter();
  const working = track.status === "queued" || track.status === "processing";

  useEffect(() => {
    if (!working) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/tracks/${track.id}`).catch(() => null);
      if (res?.ok) setTrack(await res.json());
    }, 900);
    return () => clearInterval(timer);
  }, [working, track.id]);

  const retry = async () => {
    const res = await fetch(`/api/tracks/${track.id}`, { method: "POST" }).catch(() => null);
    if (res?.ok) setTrack(await res.json());
    else setActionError("That did not work. Check that the app is still running.");
  };
  const remove = async () => {
    const res = await fetch(`/api/tracks/${track.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) router.push("/");
    else setActionError("That did not work. Check that the app is still running.");
  };

  const stage = STAGES[track.stage];
  const progress = stage.from + stage.share * track.progress;

  return (
    <main className="mx-auto max-w-7xl px-4 pt-5 pb-28 sm:px-8 print:p-0">
      <header className="mb-8 print:hidden">
        <Link href="/" className="inline-flex items-center gap-1.5 rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          <ArrowLeft className="size-4" />
          All songs
        </Link>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">{track.title}</h1>
        <p className="mt-1.5 flex flex-wrap gap-x-5 text-muted-foreground">
          {track.artist && <span>{track.artist}</span>}
          {track.status === "ready" && (
            <>
              <span>{track.key}</span>
              <span>{Math.round(track.bpm ?? 0)} BPM</span>
            </>
          )}
          {track.match && (
            <a href={track.match.url} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
              Audio from YouTube: {track.match.title}
            </a>
          )}
        </p>
      </header>

      {track.status === "ready" ? (
        <Player track={track} />
      ) : (
        <div className="flex flex-col items-center gap-5 pb-10 text-center">
          <ProgressPuck progress={working ? progress : 0} className="w-full max-w-sm" />
          {working ? (
            <div role="status">
              <p className="text-lg font-semibold">{stage.text}</p>
              <p className="mt-1 text-muted-foreground tabular-nums">
                {Math.round(progress * 100)}%. You can leave this page, it keeps going.
              </p>
            </div>
          ) : (
            <div role="alert">
              <p className="mx-auto max-w-md text-lg font-semibold text-balance">{track.error}</p>
              <div className="mt-4 flex justify-center gap-2">
                <Button size="lg" onClick={retry}>Try again</Button>
                <Button size="lg" variant="outline" onClick={remove}>Remove</Button>
              </div>
              {actionError && <p className="mt-3 text-destructive">{actionError}</p>}
            </div>
          )}
        </div>
      )}
      <Credit />
    </main>
  );
}
