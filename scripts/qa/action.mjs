// QA only: call a Next.js server action over HTTP the way the browser does, and read its return value.
import { readFileSync } from "node:fs";

let manifest;
/** Finds a server action's id by its exported name (and, when two share a name, by file). */
export function actionId(name, file) {
  manifest ??= JSON.parse(readFileSync(new URL("../../.next-e2e/server/server-reference-manifest.json", import.meta.url), "utf8"));
  const hit = Object.entries(manifest.node).filter(([, v]) => v.exportedName === name && (!file || v.filename?.includes(file)));
  if (hit.length !== 1) throw new Error(`action ${name}: ${hit.length} matches`);
  return hit[0][0];
}

/** POSTs to `page` as the action; returns { status, value, ms, raw }. `cookie` is "name=value". */
export async function callAction(base, page, name, args, cookie, file) {
  const t0 = performance.now();
  const r = await fetch(base + page, {
    method: "POST",
    headers: { "next-action": actionId(name, file), "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: base, cookie },
    body: JSON.stringify(args),
    redirect: "manual",
  });
  const raw = await r.text();
  const ms = performance.now() - t0;
  // the flight payload: line "1:" holds the action's return value
  let value;
  for (const line of raw.split("\n")) {
    const m = /^1:(.*)$/.exec(line);
    if (m) { try { value = JSON.parse(m[1]); } catch { value = m[1]; } }
  }
  return { status: r.status, value, ms, raw };
}
