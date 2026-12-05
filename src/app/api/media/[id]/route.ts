import { getSession } from "@/server/auth";
import { readMedia } from "@/server/live/media";

export const dynamic = "force-dynamic";

/** A photo, for its owner or their coach only (RLS decides). Never cached by anything shared. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const m = await readMedia(s, id);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(m.bytes), {
    headers: {
      "content-type": m.contentType,
      "cache-control": "private, no-store",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
