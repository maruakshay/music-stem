import "server-only";

export const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

/** The API has no login, so changes are only accepted from the app's own pages. */
export function isForeign(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}
