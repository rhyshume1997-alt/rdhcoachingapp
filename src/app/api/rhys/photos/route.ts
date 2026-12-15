import { getSession } from "@/server/auth";
import { isLive } from "@/server/env";
import { json, sameOrigin } from "@/server/http/guard";
import { savePhoto } from "@/server/live/brand-photos";
import { MAX_PHOTO_UPLOAD } from "@/domain/media/brand-photo";

export const dynamic = "force-dynamic";

/** Rhys uploads a photo (multipart: file, slot, alt, hasPeople, peopleOk). Skips the proxy, so it checks live mode itself. */
export async function POST(req: Request) {
  if (!isLive()) return new Response("Not found", { status: 404 });
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "coach") return json({ error: "signed out" }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PHOTO_UPLOAD + 100_000) return json({ error: "That photo's over 16MB. Send a smaller copy." }, 413);
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: "Couldn't read that upload." }, 400); }
  const file = form.get("file");
  if (!(file instanceof Blob)) return json({ error: "Pick a photo." }, 400);
  if (file.size > MAX_PHOTO_UPLOAD) return json({ error: "That photo's over 16MB. Send a smaller copy." }, 413);
  const r = await savePhoto({ userId: s.userId, role: "coach" }, {
    bytes: new Uint8Array(await file.arrayBuffer()),
    slot: String(form.get("slot") ?? ""),
    alt: String(form.get("alt") ?? ""),
    hasPeople: String(form.get("hasPeople") ?? "") === "1",
    peopleOk: String(form.get("peopleOk") ?? "") === "1",
  });
  return r.ok ? json({ ok: true, id: r.id }) : json({ error: r.error }, r.status ?? 422);
}
