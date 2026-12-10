import { revalidatePath } from "next/cache";
import { getSession } from "@/server/auth";
import { isLive } from "@/server/env";
import { json, sameOrigin } from "@/server/http/guard";
import { MAX_CLIP_UPLOAD, saveClip } from "@/server/live/clips";

export const dynamic = "force-dynamic";

/**
 * Rhys uploads a clip for one exercise: POST /api/rhys/clips?exercise=<id> with the video as the
 * raw body. It's streamed to disk, not held in memory. This route skips the proxy (which would
 * buffer and cut off anything over 10MB), so it checks live mode itself.
 */
export async function POST(req: Request) {
  if (!isLive()) return new Response("Not found", { status: 404 });
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "coach") return json({ error: "signed out" }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_CLIP_UPLOAD) return json({ error: "That clip's over 95MB. Trim it to 20 seconds or film at 1080p." }, 413);
  const exercise = new URL(req.url).searchParams.get("exercise") ?? "";
  const r = await saveClip({ userId: s.userId, role: "coach" }, exercise, req.body);
  if (!r.ok) return json({ error: r.error }, r.status ?? 422);
  revalidatePath("/rhys/exercises");
  return json({ ok: true, id: r.id });
}
