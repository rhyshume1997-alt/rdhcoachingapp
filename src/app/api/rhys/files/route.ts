import { getSession } from "@/server/auth";
import { isLive } from "@/server/env";
import { json, sameOrigin } from "@/server/http/guard";
import { MAX_PDF, saveFile } from "@/server/live/from-rhys";

export const dynamic = "force-dynamic";

/** Rhys uploads a PDF (multipart: file, title, note, audience as JSON or "announcement"). */
export async function POST(req: Request) {
  if (!isLive()) return new Response("Not found", { status: 404 }); // skips the proxy, so checks this itself
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "coach") return json({ error: "signed out" }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PDF + 100_000) return json({ error: "That's over 20MB. Compress it or split it up." }, 413);
  let form: FormData;
  try {
    form = await req.formData();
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
