import "server-only";
import { spawn } from "node:child_process";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { all, asUser, one, type Who } from "../db";
import { isUuid, newToken, uuid } from "../crypto";
import { mediaDir } from "../env";
import { fileFor } from "./media";
import { MAX_PHOTO_UPLOAD, photoProblem, sniffPhoto, type PhotoSlot } from "@/domain/media/brand-photo";

/**
 * Rhys's own photos for the app's screens. The upload is re-encoded by ffmpeg to a plain JPEG,
 * long edge 1600, with every bit of metadata dropped (a phone photo carries where it was taken).
 * Only that file is kept, under MEDIA_DIR with a random name. Postgres refuses a photo with people
 * in it unless Rhys ticked that they've all said yes, and RLS decides who can read one: Rhys, and
 * his own clients for the screens that show them.
 */

export type PhotoTranscode = (input: string, output: string) => Promise<void>;
type Result = { ok: true; id: string } | { ok: false; error: string; status?: number };

export const photoFfmpegArgs = (input: string, output: string) => [
  "-y", "-v", "error", "-i", input,
  "-vf", "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease",
  "-frames:v", "1", "-q:v", "3", "-map_metadata", "-1", "-f", "image2", "-update", "1", output,
];

export const ffmpegPhoto: PhotoTranscode = (input, output) =>
  new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", photoFfmpegArgs(input, output), { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-400); });
    const t = setTimeout(() => p.kill("SIGKILL"), 60_000);
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => { clearTimeout(t); if (code === 0) resolve(); else reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`)); });
  });

export interface BrandPhoto { id: string; slot: PhotoSlot; alt: string; hasPeople: boolean; createdAt: string }

export async function savePhoto(
  coach: Who,
  input: { bytes: Uint8Array; slot: string; alt: string; hasPeople: boolean; peopleOk: boolean },
  transcode: PhotoTranscode = ffmpegPhoto,
): Promise<Result> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can add photos.", status: 403 };
  const alt = input.alt.trim();
  const problem = photoProblem({ slot: input.slot, alt, hasPeople: input.hasPeople, peopleOk: input.peopleOk });
  if (problem) return { ok: false, error: problem, status: 422 };
  if (input.bytes.length === 0) return { ok: false, error: "That file's empty.", status: 400 };
  if (input.bytes.length > MAX_PHOTO_UPLOAD) return { ok: false, error: "That photo's over 16MB. Send a smaller copy.", status: 413 };
  if (!sniffPhoto(input.bytes)) return { ok: false, error: "That isn't a photo we can take. Use a JPEG, PNG or WebP. An iPhone photo in HEIC works from the phone's browser, or send it as a JPEG.", status: 415 };

  const tmp = path.join(mediaDir(), "tmp");
  await mkdir(tmp, { recursive: true, mode: 0o700 });
  const base = path.join(tmp, newToken());
  const inFile = `${base}.in`, outFile = `${base}.jpg`;
  try {
    await writeFile(inFile, input.bytes, { mode: 0o600 });
    try {
      await transcode(inFile, outFile);
    } catch (e) {
      console.error("photo transcode failed:", (e as Error).message);
      return { ok: false, error: "Couldn't read that photo. Try a different file." };
    }
    const out = await stat(outFile).catch(() => null);
    if (!out || out.size === 0) return { ok: false, error: "Couldn't make a photo from that." };
    const key = newToken();
    const final = fileFor(key);
    await mkdir(path.dirname(final), { recursive: true, mode: 0o700 });
    await rename(outFile, final);
    const id = uuid();
    try {
      await asUser(coach, (c) => c.query(
        `insert into brand_photo (id, coach_id, object_key, bytes, slot, alt, has_people, people_ok) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, coach.userId, key, out.size, input.slot, alt, input.hasPeople, input.peopleOk]));
    } catch (e) {
      await rm(final, { force: true });
      throw e;
    }
    return { ok: true, id };
  } finally {
    await rm(inFile, { force: true });
    await rm(outFile, { force: true });
  }
}

export async function listPhotos(coach: Who): Promise<BrandPhoto[]> {
  if (coach.role !== "coach") return [];
  return asUser(coach, (c) => all<BrandPhoto>(c, `
    select id, slot, alt, has_people "hasPeople", to_char(created_at, 'YYYY-MM-DD') "createdAt"
    from brand_photo where coach_id = $1 and deleted_at is null order by created_at desc, id`, [coach.userId]));
}

/** Takes a photo down at once and deletes the file. */
export async function removePhoto(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(id)) return { ok: false };
  const gone = await asUser(coach, (c) => one<{ object_key: string }>(c,
    "update brand_photo set deleted_at = now() where id = $1 and coach_id = $2 and deleted_at is null returning object_key", [id, coach.userId]));
  if (!gone) return { ok: false };
  await rm(fileFor(gone.object_key), { force: true });
  return { ok: true };
}

export async function movePhoto(coach: Who, id: string, slot: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (coach.role !== "coach" || !isUuid(id)) return { ok: false, error: "That photo's gone." };
  if (!["welcome", "from_rhys", "group", "spare"].includes(slot)) return { ok: false, error: "Pick where it goes." };
  const r = await asUser(coach, (c) => c.query("update brand_photo set slot = $3 where id = $1 and coach_id = $2 and deleted_at is null", [id, coach.userId, slot]));
  return (r.rowCount ?? 0) > 0 ? { ok: true } : { ok: false, error: "That photo's gone." };
}

/** Where a photo is on disk, if RLS lets this person see it. */
export async function findPhoto(who: Who, id: string): Promise<{ file: string; size: number } | null> {
  if (!isUuid(id)) return null;
  const r = await asUser(who, (c) => one<{ object_key: string }>(c, "select object_key from brand_photo where id = $1 and deleted_at is null", [id]));
  if (!r) return null;
  const file = fileFor(r.object_key);
  const s = await stat(file).catch(() => null);
  return s ? { file, size: s.size } : null;
}

/** The newest live photo for a screen, for whoever's asking (a client only gets their own coach's). */
export async function photoFor(who: Who, slot: Exclude<PhotoSlot, "spare">): Promise<{ id: string; alt: string } | null> {
  return asUser(who, (c) => one<{ id: string; alt: string }>(c,
    "select id, alt from brand_photo where slot = $1 and deleted_at is null order by created_at desc, id limit 1", [slot]));
}
