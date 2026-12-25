import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { fail } from "@/lib/server/http";
import { getTrack, trackDir } from "@/lib/server/store";
import { STEMS } from "@/lib/types";

const run = promisify(execFile);
const AUDIO = new Set<string>([...STEMS, "instrumental"]);
const DATA: Record<string, string> = {
  "analysis.json": "application/json",
  "notes.bin": "application/octet-stream",
};

/** `vocals` streams the FLAC for playback; `vocals?save` downloads it as WAV. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params;
  const dir = trackDir(id);
  const track = await getTrack(id);
  if (!dir || !track || !(AUDIO.has(name) || name in DATA)) return fail("Not found.", 404);

  const file = path.join(dir, AUDIO.has(name) ? `${name}.flac` : name);
  const info = await stat(file).catch(() => null);
  if (!info) return fail("Not found.", 404);

  if (AUDIO.has(name) && new URL(req.url).searchParams.has("save")) {
    // Written to disk first: a piped WAV has no length in its header, which some audio apps reject.
    const wav = path.join(tmpdir(), `${randomUUID()}.wav`);
    try {
      await run("ffmpeg", ["-v", "error", "-i", file, wav]);
    } catch {
      return fail("That stem could not be saved. Check that ffmpeg is installed.", 500);
    }
    const handle = await open(wav);
    await unlink(wav); // The open handle keeps the data readable until the download ends.
    const { size } = await handle.stat();
    const filename = encodeURIComponent(`${track.title} (${name}).wav`);
    return new Response(Readable.toWeb(handle.createReadStream()) as unknown as BodyInit, {
      headers: {
        "content-type": "audio/wav",
        "content-length": String(size),
        "content-disposition": `attachment; filename*=UTF-8''${filename}`,
      },
    });
  }

  return new Response(Readable.toWeb(createReadStream(file)) as unknown as BodyInit, {
    headers: {
      "content-type": DATA[name] ?? "audio/flac",
      "content-length": String(info.size),
      "cache-control": "no-cache",
    },
  });
}
