"use client";

import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { parseLink } from "@/lib/links";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function AddSong() {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"link" | "file" | null>(null);
  const [dragging, setDragging] = useState(false);

  const send = async (kind: "link" | "file", url: string, init: RequestInit) => {
    setBusy(kind);
    setError("");
    try {
      const res = await fetch(url, { method: "POST", ...init });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      router.push(`/track/${data.id}`);
    } catch (e) {
      setError(e instanceof TypeError ? "The app could not be reached. Check that it is still running." : (e as Error).message);
      setBusy(null);
    }
  };

  const sendFile = (file: File | undefined) => {
    if (!file || busy) return;
    void send("file", `/api/tracks?name=${encodeURIComponent(file.name)}`, {
      body: file,
      headers: { "content-type": "application/octet-stream" },
    });
  };

  // The whole page accepts a dropped file.
  const onDrop = useEffectEvent((e: DragEvent) => sendFile(e.dataTransfer?.files[0]));
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      onDrop(e);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  return (
    <div className="mt-8 max-w-xl">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parseLink(link)) {
            setError("Paste a link to one song on YouTube, Spotify or Apple Music. Albums and playlists do not work.");
            return;
          }
          void send("link", "/api/tracks", { body: JSON.stringify({ url: link }), headers: { "content-type": "application/json" } });
        }}
      >
        <label htmlFor="link" className="sr-only">Song link</label>
        <Input
          id="link"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setError("");
          }}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="YouTube, Spotify or Apple Music link"
          aria-invalid={!!error}
          aria-describedby={error ? "add-error" : undefined}
          className="h-12 bg-popover px-4 text-base md:text-base"
        />
        <Button type="submit" disabled={!!busy} className="h-12 px-6 text-base">
          {busy === "link" && <Loader2 className="animate-spin" />}
          Split it
        </Button>
      </form>
      {error && <p id="add-error" role="alert" className="mt-2 text-sm text-destructive">{error}</p>}

      <button
        type="button"
        disabled={!!busy}
        onClick={() => picker.current?.click()}
        className={cn(
          "mt-3 flex w-full items-center gap-3 rounded-lg border border-dashed border-input px-4 py-3.5 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring",
          dragging && "border-solid border-foreground bg-putty",
        )}
      >
        {busy === "file" ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
        <span>
          <span className="font-semibold">{busy === "file" ? "Uploading" : dragging ? "Drop to split it" : "Or use an audio file"}</span>
          <span className="block text-sm text-muted-foreground">MP3, WAV, FLAC or M4A, up to 12 minutes. This gives the best sound.</span>
        </span>
      </button>
      <input ref={picker} type="file" accept="audio/*,video/mp4,.flac,.m4a" className="hidden" onChange={(e) => sendFile(e.target.files?.[0])} />
    </div>
  );
}
