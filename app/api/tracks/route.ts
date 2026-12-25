import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeStream } from "node:stream/web";
import { parseLink } from "@/lib/links";
import { fail, isForeign } from "@/lib/server/http";
import { createTrack, listTracks } from "@/lib/server/store";

const MAX_BYTES = 300 * 1024 * 1024;

export async function GET() {
  return Response.json(await listTracks());
}

/** JSON `{ url }` imports a link. Any other body is the audio file itself, named by `?name=`. */
export async function POST(req: Request) {
  if (isForeign(req)) return fail("Not allowed.", 403);

  if (req.headers.get("content-type")?.includes("application/json")) {
    const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
    const link = typeof body?.url === "string" ? parseLink(body.url) : null;
    if (!link) return fail("Paste a link to one song on YouTube, Spotify or Apple Music.");
    return Response.json(await createTrack({ title: "Finding the song", artist: "", ...link }), { status: 201 });
  }

  const name = new URL(req.url).searchParams.get("name") ?? "";
  if (!req.body || !name) return fail("Choose an audio file.");
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 8) || ".audio";
  const title = path.basename(name, path.extname(name)).slice(0, 200) || "Untitled";

  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      done(size > MAX_BYTES ? new Error("too large") : null, chunk);
    },
  });
  try {
    const body = Readable.fromWeb(req.body as unknown as NodeStream);
    const track = await createTrack({ title, artist: "", source: "file" }, (dir) =>
      pipeline(body, limit, createWriteStream(path.join(dir, `source${ext}`))),
    );
    return Response.json(track, { status: 201 });
  } catch {
    return size > MAX_BYTES
      ? fail("That file is over 300 MB. Convert it to MP3 or FLAC first.", 413)
      : fail("The upload was interrupted. Try again.", 500);
  }
}
