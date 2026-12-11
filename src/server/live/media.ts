import "server-only";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { asUser, one, type Who } from "../db";
import { isUuid, newToken } from "../crypto";
import { mediaDir } from "../env";

/**
 * Check-in photos on the homelab's disk, under random names, outside the web root. The row in
 * Postgres says whose it is; RLS decides who can read it. Bytes are re-encoded on the phone
 * before they leave it, so there's no EXIF/GPS to strip here; we still refuse anything that
 * isn't a JPEG, PNG or WebP by its first bytes.
 */

export class MediaRefused extends Error {}
const MAX = 10 * 1024 * 1024;
const POSES = new Set(["front", "side", "back"]);

export function sniff(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export const fileFor = (key: string) => {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(key)) throw new Error("bad key");
  return path.join(mediaDir(), key.slice(0, 2), key);
};

export async function saveMedia(who: Who & { clientId: string }, m: { id: string; slot: string; bytes: Uint8Array }) {
  if (!isUuid(m.id)) throw new MediaRefused("bad id");
  if (m.bytes.length === 0 || m.bytes.length > MAX) throw new MediaRefused("Photos must be under 10MB.");
  const type = sniff(m.bytes);
  if (!type) throw new MediaRefused("That isn't a photo we can take.");
  const slot = m.slot.slice(0, 20);
  const key = newToken();
  const file = fileFor(key);
  let wrote = false;
  try {
    return await asUser(who, async (c) => {
      // the row first: of two uploads of the same photo at once, one inserts and the other waits
      // here, then finds the row and is told it's a duplicate. Only the one that inserted writes a file.
      const row = await one<{ id: string }>(c, `insert into media (id, owner_client_id, kind, object_key, content_type, bytes, pose, taken_on)
        values ($1, $2, $3, $4, $5, $6, $7, (now() at time zone 'Europe/London')::date) on conflict (id) do nothing returning id`,
        [m.id, who.clientId, POSES.has(slot) ? "progress_photo" : "checkin_image", key, type, m.bytes.length, POSES.has(slot) ? slot : null]);
      if (!row) {
        // already here: theirs is a retry; anyone else's id is refused
        const mine = await one(c, "select 1 from media where id = $1 and owner_client_id = $2", [m.id, who.clientId]);
        if (mine) return { id: m.id, duplicate: true };
        throw new MediaRefused("bad id");
      }
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.part`;
      wrote = true;
      await writeFile(tmp, m.bytes, { mode: 0o600 });
      await rename(tmp, file);
      return { id: m.id, duplicate: false };
    });
  } catch (e) {
    // the row didn't go in after all (rolled back): don't leave its file behind
    if (wrote) await Promise.all([rm(file, { force: true }), rm(`${file}.part`, { force: true })]).catch(() => {});
    throw e;
  }
}

export async function readMedia(who: Who & { clientId?: string | null }, id: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isUuid(id)) return null;
  return asUser(who, async (c) => {
    const r = await one<{ object_key: string; content_type: string; owner_client_id: string }>(c, "select object_key, content_type, owner_client_id from media where id = $1 and deleted_at is null", [id]);
    if (!r) return null;
    if (who.role === "coach") await c.query("insert into audit_log (actor_id, client_id, action, target) values ($1, $2, 'photo.view', $3)", [who.userId, r.owner_client_id, id]);
    try {
      return { bytes: await readFile(fileFor(r.object_key)), contentType: r.content_type };
    } catch {
      return null;
    }
  });
}
