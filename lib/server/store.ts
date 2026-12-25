import "server-only";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, openSync, closeSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Track } from "@/lib/types";

const ROOT = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "tracks");
const ENGINE = path.join(/*turbopackIgnore: true*/ process.cwd(), "engine");

/** Survives hot reloads. One song at a time: separation uses gigabytes of memory. */
const jobs = ((globalThis as { __jobs?: unknown }).__jobs ??= {
  tail: Promise.resolve(),
  active: new Set<string>(),
  stop: new Map<string, () => void>(),
}) as { tail: Promise<void>; active: Set<string>; stop: Map<string, () => void> };

export function trackDir(id: string) {
  if (!/^[a-z0-9-]{4,40}$/.test(id)) return null;
  return path.join(ROOT, id);
}

async function writeStatus(track: Track) {
  const file = path.join(ROOT, track.id, "status.json");
  await writeFile(`${file}.new`, JSON.stringify(track));
  await rename(`${file}.new`, file);
}

export async function getTrack(id: string): Promise<Track | null> {
  const dir = trackDir(id);
  if (!dir) return null;
  try {
    const track = JSON.parse(await readFile(path.join(dir, "status.json"), "utf8")) as Track;
    if ((track.status === "queued" || track.status === "processing") && !jobs.active.has(id)) {
      return { ...track, status: "failed", error: "Processing stopped before it finished. Try again." };
    }
    return track;
  } catch {
    return null;
  }
}

export async function listTracks(): Promise<Track[]> {
  const ids = await readdir(ROOT).catch(() => [] as string[]);
  const tracks = await Promise.all(ids.map(getTrack));
  return tracks.filter((t) => t !== null).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function createTrack(
  fields: Pick<Track, "title" | "artist" | "source" | "url">,
  saveSource?: (dir: string) => Promise<void>,
) {
  const id = randomUUID();
  const dir = path.join(ROOT, id);
  await mkdir(dir, { recursive: true });
  try {
    await saveSource?.(dir);
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
  const track: Track = { ...fields, id, status: "queued", stage: "queued", progress: 0, createdAt: Date.now() };
  await writeStatus(track);
  enqueue(id);
  return track;
}

export async function retryTrack(id: string) {
  const track = await getTrack(id);
  if (!track || track.status !== "failed") return track;
  const next: Track = { ...track, status: "queued", stage: "queued", progress: 0, error: null };
  await writeStatus(next);
  enqueue(id);
  return next;
}

export async function deleteTrack(id: string) {
  const dir = trackDir(id);
  if (!dir) return;
  jobs.active.delete(id);
  jobs.stop.get(id)?.();
  await rm(dir, { recursive: true, force: true });
}

function enqueue(id: string) {
  jobs.active.add(id);
  jobs.tail = jobs.tail.then(async () => {
    if (!jobs.active.has(id)) return;
    try {
      await runWorker(id);
    } catch (e) {
      const track = await getTrack(id);
      if (track) await writeStatus({ ...track, status: "failed", error: (e as Error).message }).catch(() => {});
    } finally {
      jobs.active.delete(id);
    }
  });
}

function runWorker(id: string) {
  const python = path.join(ENGINE, ".venv", "bin", "python");
  if (!existsSync(python)) {
    throw new Error("The audio engine is not installed. Run: pnpm engine:install");
  }
  const dir = path.join(ROOT, id);
  const log = openSync(path.join(dir, "worker.log"), "w");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(python, [path.join(ENGINE, "worker.py"), dir], { stdio: ["ignore", log, log] });
    closeSync(log);
    jobs.stop.set(id, () => child.kill());
    child.on("error", reject);
    child.on("close", (code) => {
      jobs.stop.delete(id);
      // Codes 0 to 2 mean the worker already recorded its own outcome.
      if (code !== null && code <= 2) resolve();
      else reject(new Error("The audio engine stopped unexpectedly. The computer may be low on memory."));
    });
  });
}
