import type { Track } from "./types";

/** Reads a pasted link. Only known hosts pass, because the server will open it. */
export function parseLink(text: string): { url: string; source: Track["source"] } | null {
  let u: URL;
  try {
    const t = text.trim();
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (host === "youtu.be" || host === "youtube.com" || host === "music.youtube.com") {
    const id =
      host === "youtu.be"
        ? u.pathname.slice(1)
        : (u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]);
    return id && /^[\w-]{11}$/.test(id)
      ? { url: `https://www.youtube.com/watch?v=${id}`, source: "youtube" }
      : null;
  }
  if (host === "open.spotify.com") {
    const id = u.pathname.match(/\/track\/([A-Za-z0-9]+)/)?.[1];
    return id ? { url: `https://open.spotify.com/track/${id}`, source: "spotify" } : null;
  }
  if (host === "music.apple.com") {
    const song = /^\d+$/.test(u.searchParams.get("i") ?? "") || /\/song\//.test(u.pathname);
    return song ? { url: `https://music.apple.com${u.pathname}${u.search}`, source: "apple" } : null;
  }
  return null;
}
