import { connection } from "next/server";
import { AddSong } from "@/components/add-song";
import { Credit } from "@/components/credit";
import { Library } from "@/components/library";
import { ProgressPuck } from "@/components/puck";
import { listTracks } from "@/lib/server/store";

export default async function Home() {
  await connection();
  const tracks = await listTracks();
  return (
    <main className="mx-auto max-w-6xl px-4 pt-6 pb-20 sm:px-8">
      <p className="font-bold">Music Expander</p>
      <div className="mt-8 grid items-center gap-x-16 gap-y-8 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div>
          <h1 className="text-4xl leading-[1.08] font-bold tracking-tight text-balance sm:text-6xl">
            Take any song apart.
          </h1>
          <p className="mt-4 max-w-[52ch] text-lg text-pretty text-muted-foreground">
            Get the vocals, drums, bass, guitar and piano on their own sliders, hear each octave, and read the chords as
            it plays.
          </p>
          <AddSong />
        </div>
        <ProgressPuck progress={null} className="mx-auto w-full max-w-xs lg:max-w-none" />
      </div>
      {tracks.length > 0 && <Library initial={tracks} />}
      <Credit />
    </main>
  );
}
