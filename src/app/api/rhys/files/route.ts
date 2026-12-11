import { getSession } from "@/server/auth";
import { isLive } from "@/server/env";
import { json, sameOrigin } from "@/server/http/guard";
import { MAX_PDF, saveFile } from "@/server/live/from-rhys";

export const dynamic = "force-dynamic";

/** the PDF plus room for the form's other fields */
const LIMIT = MAX_PDF + 100_000;

/** The request body, or "too_big" as soon as it passes `max` bytes (the rest isn't read). */
async function readCapped(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | "too_big"> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => {}); return "too_big"; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

/** Rhys uploads a PDF (multipart: file, title, note, audience as JSON or "announcement"). */
export async function POST(req: Request) {
  if (!isLive()) return new Response("Not found", { status: 404 }); // skips the proxy, so checks this itself
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "coach") return json({ error: "signed out" }, 401);
  const tooBig = () => json({ error: "That's over 20MB. Compress it or split it up." }, 413);
  if (Number(req.headers.get("content-length") ?? 0) > LIMIT) return tooBig();
  // read the body ourselves, counting bytes, and stop at the limit whatever content-length said
  const body = await readCapped(req, LIMIT);
  if (body === "too_big") return tooBig();
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch {
    return json({ error: "Couldn't read that upload." }, 400);
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) return json({ error: "Pick a PDF." }, 400);
  if (file.size > MAX_PDF) return json({ error: "That's over 20MB. Compress it or split it up." }, 413);
  const rawAud = String(form.get("audience") ?? "");
  let audience: unknown = "announcement";
  if (rawAud !== "announcement") {
    try { audience = JSON.parse(rawAud); } catch { return json({ error: "Pick who it's for." }, 400); }
  }
  const r = await saveFile({ userId: s.userId, role: "coach" }, {
    title: String(form.get("title") ?? ""), note: String(form.get("note") ?? ""),
    fileName: file instanceof File ? file.name : "file.pdf", audience, bytes: new Uint8Array(await file.arrayBuffer()),
  });
  return r.ok ? json({ ok: true, id: r.id }) : json({ error: r.error }, 422);
}
