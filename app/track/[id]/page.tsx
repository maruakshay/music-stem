import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TrackView } from "@/components/track-view";
import { getTrack } from "@/lib/server/store";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const track = await getTrack((await params).id);
  return { title: track ? `${track.title} | Music Expander` : "Music Expander" };
}

export default async function TrackPage({ params }: Props) {
  const track = await getTrack((await params).id);
  if (!track) notFound();
  return <TrackView initial={track} />;
}
