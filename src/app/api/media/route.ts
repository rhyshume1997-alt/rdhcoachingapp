import { getSession } from "@/server/auth";
import { json, sameOrigin } from "@/server/http/guard";
import { saveMedia, MediaRefused } from "@/server/live/media";

export const dynamic = "force-dynamic";

/** A check-in photo, already re-encoded on the phone (no EXIF/GPS). JPEG, PNG or WebP, 10MB at most. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "client" || !s.clientId) return json({ error: "signed out" }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > 11_000_000) return json({ error: "too big" }, 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "bad form" }, 400);
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) return json({ error: "no file" }, 400);
  try {
    const r = await saveMedia({ userId: s.userId, role: "client", clientId: s.clientId }, {
      id: String(form.get("mediaId") ?? ""),
      slot: String(form.get("slot") ?? ""),
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof MediaRefused) return json({ error: e.message }, 422);
    console.error("media failed", (e as Error).message);
    return json({ error: "server" }, 500);
  }
}
