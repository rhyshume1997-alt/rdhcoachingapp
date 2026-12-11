import "server-only";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { asUser, one, type Who } from "../db";
import { isUuid, newToken, uuid } from "../crypto";
import { mediaDir } from "../env";
import { fileFor } from "./media";

/**
 * Rhys's own exercise clips. He films 5 to 20 seconds on his phone and uploads it; ffmpeg turns
 * it into a small silent H.264 MP4 that every phone can play, with all metadata dropped (phone
 * videos carry the location they were filmed at). Only the re-encoded file is kept. Clips live
 * under MEDIA_DIR next to photos, under random names, and RLS decides who can read them:
 * Rhys, and his own clients.
 */

export const MAX_CLIP_UPLOAD = 95 * 1024 * 1024; // Cloudflare refuses bodies over 100MB
const MAX_CLIP_OUT = 25 * 1024 * 1024;
const KEEP_SECONDS = 20;

export type Transcode = (input: string, output: string) => Promise<void>;
type Result = { ok: true; id: string } | { ok: false; error: string; status?: number };

/** MP4 and MOV both start with an ftyp box; WebM/Matroska with the EBML magic. */
export function sniffVideo(b: Uint8Array): "mp4" | "webm" | null {
  if (b.length >= 12 && String.fromCharCode(...b.slice(4, 8)) === "ftyp") return "mp4";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  return null;
}

/** The ffmpeg settings: first 20s, no sound, long edge ≤ 960px, H.264 for every phone, no metadata. */
export const ffmpegArgs = (input: string, output: string) => [
  "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
  // only ever read the uploaded file itself: no network, no playlists pointing elsewhere
  "-protocol_whitelist", "file", "-i", input,
  "-t", String(KEEP_SECONDS), "-map", "0:v:0", "-an", "-sn", "-dn",
  "-map_metadata", "-1", "-map_chapters", "-1",
  "-vf", "scale=w='min(960,iw)':h='min(960,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
  "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-threads", "2",
  "-movflags", "+faststart", "-f", "mp4", output,
];

export const ffmpegTranscode: Transcode = (input, output) =>
  new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ffmpegArgs(input, output), { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d: Buffer) => { if (err.length < 2000) err += d.toString(); });
    const t = setTimeout(() => p.kill("SIGKILL"), 120_000);
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => { clearTimeout(t); if (code === 0) resolve(); else reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`)); });
  });

const tmpDir = () => path.join(mediaDir(), "tmp");

async function firstBytes(file: string, n = 16): Promise<Uint8Array> {
  const h = await open(file, "r");
  try {
    const b = Buffer.alloc(n);
    const { bytesRead } = await h.read(b, 0, n, 0);
    return b.subarray(0, bytesRead);
  } finally {
    await h.close();
  }
}

/** Streams the upload to disk, refusing it past the size limit. */
async function receive(body: ReadableStream<Uint8Array>, file: string): Promise<number> {
  let n = 0;
  const counted = Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>).map((chunk: Buffer) => {
    n += chunk.length;
    if (n > MAX_CLIP_UPLOAD) throw new ClipRefused("That clip's over 95MB. Trim it to 20 seconds or film at 1080p.", 413);
    return chunk;
  });
  await pipeline(counted, createWriteStream(file, { mode: 0o600 }));
  return n;
}

class ClipRefused extends Error {
  constructor(message: string, readonly status = 422) { super(message); }
}

export async function saveClip(coach: Who, exerciseId: string, body: ReadableStream<Uint8Array> | null, transcode: Transcode = ffmpegTranscode): Promise<Result> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can add clips.", status: 403 };
  if (!isUuid(exerciseId)) return { ok: false, error: "No such exercise.", status: 404 };
  if (!body) return { ok: false, error: "Pick a video." , status: 400 };
  const mine = await asUser(coach, (c) => one(c, "select 1 from exercise where id = $1 and coach_id = $2", [exerciseId, coach.userId]));
  if (!mine) return { ok: false, error: "No such exercise.", status: 404 };

  await mkdir(tmpDir(), { recursive: true, mode: 0o700 });
  const base = path.join(tmpDir(), newToken());
  const input = `${base}.in`, output = `${base}.mp4`;
  try {
    const size = await receive(body, input);
    if (size === 0) return { ok: false, error: "That file's empty.", status: 400 };
    if (!sniffVideo(await firstBytes(input))) return { ok: false, error: "That isn't a video we can take. Use one straight from your phone's camera.", status: 415 };
    try {
      await transcode(input, output);
    } catch (e) {
      console.error("clip transcode failed:", (e as Error).message);
      return { ok: false, error: "Couldn't read that video. Try filming it again, or a different file." };
    }
    const out = await stat(output).catch(() => null);
    if (!out || out.size === 0 || out.size > MAX_CLIP_OUT || sniffVideo(await firstBytes(output)) !== "mp4") return { ok: false, error: "Couldn't make a clip from that video." };

    const key = newToken();
    const final = fileFor(key);
    await mkdir(path.dirname(final), { recursive: true, mode: 0o700 });
    await rename(output, final);
    const id = uuid();
    let old: string | null = null;
    try {
      old = await asUser(coach, async (c) => {
        const prev = await one<{ demo_media_id: string | null }>(c, "select demo_media_id from exercise where id = $1", [exerciseId]);
        await c.query(`insert into media (id, coach_id, kind, object_key, content_type, bytes) values ($1, $2, 'exercise_demo', $3, 'video/mp4', $4)`, [id, coach.userId, key, out.size]);
        await c.query("update exercise set demo_media_id = $2 where id = $1", [exerciseId, id]);
        if (!prev?.demo_media_id) return null;
        const gone = await one<{ object_key: string }>(c, "update media set deleted_at = now() where id = $1 and deleted_at is null returning object_key", [prev.demo_media_id]);
        return gone?.object_key ?? null;
      });
    } catch (e) {
      await rm(final, { force: true });
      throw e;
    }
    if (old) await rm(fileFor(old), { force: true });
    return { ok: true, id };
  } catch (e) {
    if (e instanceof ClipRefused) return { ok: false, error: e.message, status: e.status };
    throw e;
  } finally {
    await rm(input, { force: true });
    await rm(output, { force: true });
  }
}

export async function removeClip(coach: Who, exerciseId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(exerciseId)) return { ok: false, error: "No such exercise." };
  const r = await asUser(coach, async (c) => {
    const ex = await one<{ demo_media_id: string | null }>(c, "select demo_media_id from exercise where id = $1 and coach_id = $2", [exerciseId, coach.userId]);
    if (!ex) return { found: false as const };
    if (!ex.demo_media_id) return { found: true as const, key: null };
    await c.query("update exercise set demo_media_id = null where id = $1", [exerciseId]);
    const gone = await one<{ object_key: string }>(c, "update media set deleted_at = now() where id = $1 and deleted_at is null returning object_key", [ex.demo_media_id]);
    return { found: true as const, key: gone?.object_key ?? null };
  });
  if (!r.found) return { ok: false, error: "No such exercise." };
  if (r.key) await rm(fileFor(r.key), { force: true });
  return { ok: true };
}

/** Where a clip is on disk, if RLS lets this person see it. */
export async function findClip(who: Who, id: string): Promise<{ file: string; size: number } | null> {
  if (!isUuid(id)) return null;
  const r = await asUser(who, (c) => one<{ object_key: string }>(c, "select object_key from media where id = $1 and kind = 'exercise_demo' and deleted_at is null", [id]));
  if (!r) return null;
  const file = fileFor(r.object_key);
  const s = await stat(file).catch(() => null);
  return s ? { file, size: s.size } : null;
}

/** Reads a Range header for one span. null = whole file; "bad" = can't satisfy. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | "bad" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return "bad";
  let start: number, end: number;
  if (!m[1]) { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (start > end || start >= size) return "bad";
  return { start, end };
}
