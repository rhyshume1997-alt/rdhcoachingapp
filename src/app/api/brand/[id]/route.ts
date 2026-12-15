import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getSession } from "@/server/auth";
import { findPhoto } from "@/server/live/brand-photos";

export const dynamic = "force-dynamic";

/** One of Rhys's photos, for Rhys and his own clients (RLS decides). Never cached by anything shared. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const photo = await findPhoto(s, id);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(Readable.toWeb(createReadStream(photo.file)) as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": "image/jpeg",
      "content-length": String(photo.size),
      "cache-control": "private, max-age=86400, immutable",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
