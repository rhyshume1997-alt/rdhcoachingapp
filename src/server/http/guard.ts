import "server-only";
import { appUrl } from "../env";

/**
 * Same-origin check for state-changing API calls. The session cookie is SameSite=Lax, which
 * already stops cross-site POSTs; this is the second lock.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try {
    const o = new URL(origin);
    const app = new URL(appUrl());
    if (o.host === app.host) return true;
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return !!host && o.host === host;
  } catch {
    return false;
  }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
