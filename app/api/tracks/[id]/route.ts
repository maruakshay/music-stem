import { fail, isForeign } from "@/lib/server/http";
import { deleteTrack, getTrack, retryTrack } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const track = await getTrack((await params).id);
  return track ? Response.json(track) : fail("That track does not exist.", 404);
}

/** Runs a failed track again. */
export async function POST(req: Request, { params }: Ctx) {
  if (isForeign(req)) return fail("Not allowed.", 403);
  const track = await retryTrack((await params).id);
  return track ? Response.json(track) : fail("That track does not exist.", 404);
}

export async function DELETE(req: Request, { params }: Ctx) {
  if (isForeign(req)) return fail("Not allowed.", 403);
  await deleteTrack((await params).id);
  return new Response(null, { status: 204 });
}
