import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  announcementProblems, fileProblems, looksLikePdf, todayCard,
  type Announcement, type Audience, type CoachFile, type Win, type WinKind,
} from "@/domain/coaching/broadcasts";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, newToken, uuid } from "../crypto";
import { mediaDir } from "../env";

/**
 * From Rhys, live: announcements, PDFs and wins. Who gets what is decided in Postgres
 * (announcement_reaches_me / file_reaches_me); a client never sees audience rows, so they can't
 * tell who else got something. PDFs live on disk under random names, like check-in photos.
 */

type ClientWho = Who & { clientId: string };
const iso = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const WIN_KINDS: WinKind[] = ["pr", "consistency", "milestone", "strength"];

const pdfPath = (key: string) => {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(key)) throw new Error("bad key");
  return path.join(mediaDir(), "pdf", key.slice(0, 2), key);
};

/** Audience rows back into the domain shape. Tiers win if a row set somehow has both. */
function audienceOf(kind: string, rows: { tier_id: string | null; client_id: string | null }[]): Audience {
  if (kind === "all") return { kind: "all" };
  const tierIds = rows.map((r) => r.tier_id).filter(Boolean) as string[];
  if (tierIds.length) return { kind: "tiers", tierIds };
  return { kind: "clients", clientIds: rows.map((r) => r.client_id).filter(Boolean) as string[] };
}

async function writeAudience(c: Tx, table: "announcement_audience" | "coach_file_audience", col: "announcement_id" | "file_id", id: string, a: Audience) {
  if (a.kind === "tiers") for (const t of new Set(a.tierIds)) await c.query(`insert into ${table} (${col}, tier_id) values ($1, $2)`, [id, t]);
  if (a.kind === "clients") for (const x of new Set(a.clientIds)) await c.query(`insert into ${table} (${col}, client_id) values ($1, $2)`, [id, x]);
}

function cleanAudience(a: unknown): Audience | null {
  const x = a as { kind?: unknown; tierIds?: unknown; clientIds?: unknown } | null;
  if (!x || typeof x !== "object") return null;
  if (x.kind === "all") return { kind: "all" };
  if (x.kind === "tiers" && Array.isArray(x.tierIds) && x.tierIds.every(isUuid) && x.tierIds.length <= 20) return { kind: "tiers", tierIds: x.tierIds as string[] };
  if (x.kind === "clients" && Array.isArray(x.clientIds) && x.clientIds.every(isUuid) && x.clientIds.length <= 500) return { kind: "clients", clientIds: x.clientIds as string[] };
  return null;
}

/** Current clients and their tiers, as RLS lets this coach see them. */
async function clientTiers(c: Tx) {
  const rows = await all<{ id: string; name: string; tier_id: string | null }>(c, "select id, preferred_name name, tier_id from client where status <> 'archived' order by preferred_name");
  // a client with no tier still counts for "everyone" and for being picked by name
  const clientTier = Object.fromEntries(rows.map((r) => [r.id, r.tier_id ?? ""]));
  return { rows, clientTier };
}

/* ------------------------------ Rhys ------------------------------ */

export interface SentAnnouncement extends Announcement { reached: number; read: number }
export interface SentFile extends CoachFile { inAnnouncementOnly: boolean }

export async function loadUpdates(coach: Who) {
  return asUser(coach, async (c) => {
    const { rows: clients, clientTier } = await clientTiers(c);
    const tiers = await all<{ id: string; name: string }>(c, "select id, name from coaching_tier where archived_at is null order by sort, name");
    const anns = await all<{ id: string; title: string; body: string; file_id: string | null; audience: string; pinned: boolean; sent_at: string; read: number }>(c, `
      select a.id, a.title, a.body, a.file_id, a.audience::text audience, a.pinned, ${iso("a.sent_at")} sent_at,
             (select count(*)::int from from_rhys_read r where r.item_kind = 'announcement' and r.item_id = a.id) read
        from announcement a where a.deleted_at is null order by a.sent_at desc limit 100`);
    const annAud = await all<{ announcement_id: string; tier_id: string | null; client_id: string | null }>(c, "select announcement_id, tier_id, client_id from announcement_audience where announcement_id = any($1::uuid[])", [anns.map((a) => a.id)]);
    const files = await all<{ id: string; title: string; note: string | null; file_name: string; bytes: number; audience: string; created_at: string }>(c, `
      select id, title, note, file_name, bytes, audience::text audience, ${iso("created_at")} created_at from coach_file where deleted_at is null order by created_at desc limit 200`);
    const fileAud = await all<{ file_id: string; tier_id: string | null; client_id: string | null }>(c, "select file_id, tier_id, client_id from coach_file_audience where file_id = any($1::uuid[])", [files.map((f) => f.id)]);
    const reachCount = (a: Audience) => clients.filter((x) => a.kind === "all" || (a.kind === "tiers" ? !!x.tier_id && a.tierIds.includes(x.tier_id) : a.clientIds.includes(x.id))).length;
    const announcements: SentAnnouncement[] = anns.map((a) => {
      const audience = audienceOf(a.audience, annAud.filter((r) => r.announcement_id === a.id));
      return { id: a.id, title: a.title, body: a.body, sentAt: a.sent_at, audience, pinned: a.pinned, fileId: a.file_id ?? undefined, reached: reachCount(audience), read: a.read };
    });
    const sentFiles: SentFile[] = files.map((f) => {
      const rows = fileAud.filter((r) => r.file_id === f.id);
      return {
        id: f.id, title: f.title, note: f.note ?? undefined, fileName: f.file_name, sizeBytes: f.bytes, addedAt: f.created_at,
        audience: audienceOf(f.audience, rows), inAnnouncementOnly: f.audience === "listed" && rows.length === 0,
      };
    });
    return { announcements, files: sentFiles, tiers, clients: clients.map((x) => ({ id: x.id, name: x.name, tierId: x.tier_id })), clientTier };
  });
}

export async function sendAnnouncement(coach: Who, input: { title: string; body: string; audience: unknown; pinned: boolean; fileId?: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const audience = cleanAudience(input.audience);
  if (!audience) return { ok: false, error: "Pick who it's for." };
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").trim();
  return asUser(coach, async (c) => {
    const { clientTier } = await clientTiers(c);
    const problems = announcementProblems({ title, body, audience }, clientTier);
    if (problems.length) return { ok: false as const, error: problems.join(" ") };
    const fileId = input.fileId || null;
    if (fileId && (!isUuid(fileId) || !(await one(c, "select 1 from coach_file where id = $1 and deleted_at is null", [fileId])))) return { ok: false as const, error: "That file's gone. Pick another." };
    const id = uuid();
    await c.query("insert into announcement (id, coach_id, title, body, file_id, audience, pinned) values ($1,$2,$3,$4,$5,$6,$7)",
      [id, coach.userId, title, body, fileId, audience.kind === "all" ? "all" : "listed", !!input.pinned]);
    await writeAudience(c, "announcement_audience", "announcement_id", id, audience);
    return { ok: true as const, id };
  });
}

export async function takeDownAnnouncement(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (!isUuid(id)) return { ok: false };
  const r = await asUser(coach, (c) => c.query("update announcement set deleted_at = now() where id = $1 and deleted_at is null", [id]));
  return { ok: (r.rowCount ?? 0) > 0 };
}

export const MAX_PDF = 20 * 1024 * 1024;

export async function saveFile(coach: Who, f: { title: string; note: string; fileName: string; audience: unknown; bytes: Uint8Array }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  // "announcement" means: only for whoever gets the announcement it's attached to
  const audience: Audience | "announcement" | null = f.audience === "announcement" ? "announcement" : cleanAudience(f.audience);
  if (!audience) return { ok: false, error: "Pick who it's for." };
  const title = String(f.title ?? "").trim().slice(0, 80);
  const note = String(f.note ?? "").trim().slice(0, 140) || null;
  const problems = fileProblems({ head: f.bytes.subarray(0, 8), sizeBytes: f.bytes.length, title });
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const fileName = (String(f.fileName ?? "").replace(/[^\w .()-]/g, "").trim().slice(0, 100) || "file") .replace(/(\.pdf)?$/i, ".pdf");
  return asUser(coach, async (c) => {
    if (audience !== "announcement" && audience.kind !== "all") {
      const { clientTier } = await clientTiers(c);
      const n = Object.entries(clientTier).filter(([id, t]) => (audience.kind === "tiers" ? audience.tierIds.includes(t) : audience.clientIds.includes(id))).length;
      if (n === 0) return { ok: false as const, error: "Nobody's in that audience. Pick a tier or some clients." };
    }
    const key = newToken();
    const file = pdfPath(key);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.part`, f.bytes, { mode: 0o600 });
    await rename(`${file}.part`, file);
    const id = uuid();
    await c.query(`insert into coach_file (id, coach_id, title, note, object_key, file_name, bytes, sha256, audience) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, coach.userId, title, note, key, fileName, f.bytes.length, createHash("sha256").update(f.bytes).digest("hex"), audience !== "announcement" && audience.kind === "all" ? "all" : "listed"]);
    if (audience !== "announcement") await writeAudience(c, "coach_file_audience", "file_id", id, audience);
    return { ok: true as const, id };
  });
}

export async function removeFile(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (!isUuid(id)) return { ok: false };
  const r = await asUser(coach, (c) => c.query("update coach_file set deleted_at = now() where id = $1 and deleted_at is null", [id]));
  return { ok: (r.rowCount ?? 0) > 0 };
}

export async function sendWin(coach: Who, clientId: string, kind: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = String(text ?? "").trim();
  if (!isUuid(clientId)) return { ok: false, error: "Unknown client." };
  if (!WIN_KINDS.includes(kind as WinKind)) return { ok: false, error: "Pick what it's for." };
  if (!body) return { ok: false, error: "Write the message." };
  if (body.length > 500) return { ok: false, error: "Keep it under 500 characters." };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1 and status <> 'archived'", [clientId]))) return { ok: false as const, error: "Unknown client." };
    await c.query("insert into coach_win (id, coach_id, client_id, kind, body) values ($1,$2,$3,$4,$5)", [uuid(), coach.userId, clientId, kind, body]);
    return { ok: true as const };
  });
}

export async function winsFor(coach: Who, clientId: string): Promise<Win[]> {
  if (!isUuid(clientId)) return [];
  return asUser(coach, (c) => all<Win>(c, `select id, client_id "clientId", kind, body text, ${iso("sent_at")} "sentAt" from coach_win where client_id = $1 order by sent_at desc limit 20`, [clientId]));
}

/* ------------------------------ the client ------------------------------ */

export interface ClientFromRhys { announcements: Announcement[]; files: CoachFile[]; wins: Win[]; read: string[] }

export async function fromRhys(who: ClientWho): Promise<ClientFromRhys> {
  return asUser(who, async (c) => {
    // RLS only returns what reaches this client; no audience rows are read
    const anns = await all<{ id: string; title: string; body: string; file_id: string | null; pinned: boolean; sent_at: string }>(c, `
      select id, title, body, file_id, pinned, ${iso("sent_at")} sent_at from announcement order by pinned desc, sent_at desc limit 100`);
    const files = await all<{ id: string; title: string; note: string | null; file_name: string; bytes: number; created_at: string }>(c, `
      select id, title, note, file_name, bytes, ${iso("created_at")} created_at from coach_file order by created_at desc limit 100`);
    const wins = await all<Win>(c, `select id, client_id "clientId", kind, body text, ${iso("sent_at")} "sentAt" from coach_win order by sent_at desc limit 50`);
    const read = (await all<{ item_id: string }>(c, "select item_id from from_rhys_read")).map((r) => r.item_id);
    return {
      announcements: anns.map((a) => ({ id: a.id, title: a.title, body: a.body, sentAt: a.sent_at, pinned: a.pinned, fileId: a.file_id ?? undefined, audience: { kind: "all" } })),
      files: files.map((f) => ({ id: f.id, title: f.title, note: f.note ?? undefined, fileName: f.file_name, sizeBytes: f.bytes, addedAt: f.created_at, audience: { kind: "all" } })),
      wins,
      read,
    };
  });
}

/** For the Today card: the newest unread pinned announcement, else the newest unread one. */
export async function todayAnnouncement(who: ClientWho): Promise<Pick<Announcement, "id" | "title" | "pinned"> | null> {
  const f = await fromRhys(who);
  const a = todayCard(f.announcements, new Set(f.read));
  return a ? { id: a.id, title: a.title, pinned: a.pinned } : null;
}

export async function markRead(who: ClientWho, kind: "announcement" | "win", ids: string[]): Promise<void> {
  const clean = [...new Set(ids)].filter(isUuid).slice(0, 100);
  if (!clean.length || (kind !== "announcement" && kind !== "win")) return;
  await asUser(who, (c) => c.query(
    "insert into from_rhys_read (client_id, item_kind, item_id) select $1, $2, unnest($3::uuid[]) on conflict do nothing",
    [who.clientId, kind, clean]));
}

/** A PDF's bytes, if RLS lets this person see the file. */
export async function readPdf(who: Who, id: string): Promise<{ bytes: Buffer; fileName: string } | null> {
  if (!isUuid(id)) return null;
  return asUser(who, async (c) => {
    const r = await one<{ object_key: string; file_name: string }>(c, "select object_key, file_name from coach_file where id = $1 and deleted_at is null", [id]);
    if (!r) return null;
    try {
      const bytes = await readFile(pdfPath(r.object_key));
      return looksLikePdf(bytes.subarray(0, 8)) ? { bytes, fileName: r.file_name } : null;
    } catch {
      return null;
    }
  });
}
