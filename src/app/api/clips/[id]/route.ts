import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getSession } from "@/server/auth";
import { findClip, parseRange } from "@/server/live/clips";

export const dynamic = "force-dynamic";

/**
 * One of Rhys's exercise clips, for Rhys and his clients (RLS decides). Answers Range requests,
 * which Safari needs before it will play a video. A new upload gets a new id, so a phone can
 * keep its copy.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const clip = await findClip(s, id);
  if (!clip) return new Response("Not found", { status: 404 });
  const headers: Record<string, string> = {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=604800, immutable",
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  };
  const range = parseRange(req.headers.get("range"), clip.size);
  if (range === "bad") return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${clip.size}` } });
  const { start, end } = range ?? { start: 0, end: clip.size - 1 };
  const body = Readable.toWeb(createReadStream(clip.file, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: { ...headers, "content-length": String(end - start + 1), ...(range ? { "content-range": `bytes ${start}-${end}/${clip.size}` } : {}) },
  });
}
