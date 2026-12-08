import "server-only";
import { CATEGORIES, contentProblems, type Category, type ContentItem, type ContentKind } from "@/domain/content/library";
import { all, asUser, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";

/**
 * Rhys's library, live. Who sees what is decided in Postgres: `content_reaches_me()` only lets a
 * client read published items aimed at their tier (or at every tier), and clients can't read the
 * audience rows at all, so they never learn what other tiers get.
 */

type Result = { ok: true; id?: string } | { ok: false; error: string };
const KINDS: ContentKind[] = ["video", "read", "link"];

interface Row { id: string; title: string; kind: ContentKind; category: Category; url: string | null; body: string | null; summary: string | null; minutes: number | null; published: boolean; added: string; tiers: string[] | null }
const toItem = (r: Row): ContentItem => ({
  id: r.id, title: r.title, kind: r.kind, category: r.category, url: r.url ?? undefined, body: r.body ?? undefined,
  summary: r.summary ?? undefined, minutes: r.minutes ?? undefined, tierIds: r.tiers ?? [], published: r.published, addedAt: r.added,
});
const BASE = `select i.id, i.title, i.kind, i.category, i.url, i.body, i.summary, i.minutes, i.published,
  to_char((i.added_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') added`;

/** What this client can see: RLS has already dropped drafts and other tiers' items. */
export async function myLibrary(who: Who & { clientId: string }): Promise<ContentItem[]> {
  return asUser(who, async (c) => (await all<Row>(c, `${BASE}, null::uuid[] tiers from content_item i order by i.added_at desc`)).map(toItem));
}

export interface CoachLibrary { items: ContentItem[]; tiers: { id: string; name: string }[]; today: string }

export async function coachLibrary(coach: Who): Promise<CoachLibrary> {
  return asUser(coach, async (c) => ({
    today: londonDate(),
    items: (await all<Row>(c, `${BASE}, array(select a.tier_id from content_audience a where a.content_id = i.id) tiers from content_item i order by i.added_at desc`)).map(toItem),
    tiers: await all<{ id: string; name: string }>(c, "select id, name from coaching_tier where archived_at is null order by sort, name"),
  }));
}

/** Add or edit an item. New items come in with any id that isn't a uuid; the server gives them one. */
export async function saveContent(coach: Who, input: Partial<ContentItem>, publish: boolean): Promise<Result> {
  const kind = input.kind as ContentKind;
  if (!KINDS.includes(kind)) return { ok: false, error: "Pick what kind of thing it is." };
  const category = input.category as Category;
  if (!CATEGORIES.includes(category)) return { ok: false, error: "Pick a category." };
  const item = {
    title: String(input.title ?? "").trim(),
    kind,
    url: kind === "read" ? undefined : String(input.url ?? "").trim() || undefined,
    body: kind === "read" ? String(input.body ?? "").trim() : undefined,
    minutes: input.minutes == null || (input.minutes as unknown) === "" ? undefined : Math.round(Number(input.minutes)),
  };
  const probs = contentProblems(item);
  if (probs.length) return { ok: false, error: probs[0]! };
  if (item.body && item.body.length > 5000) return { ok: false, error: "Keep a read under 5,000 characters." };
  const summary = String(input.summary ?? "").trim();
  if (summary.length > 120) return { ok: false, error: "Keep the line under the title under 120 characters." };
  const tierIds = [...new Set((input.tierIds ?? []).map(String))];
  if (tierIds.some((t) => !isUuid(t))) return { ok: false, error: "One of those tiers has gone. Reload and try again." };

  return asUser(coach, async (c) => {
    const known = (await all<{ id: string }>(c, "select id from coaching_tier where id = any($1) and archived_at is null", [tierIds])).length;
    if (known !== tierIds.length) return { ok: false as const, error: "One of those tiers has gone. Reload and try again." };
    const existing = input.id && isUuid(input.id) ? input.id : null;
    const vals = [item.title, kind, category, item.url ?? null, item.body ?? null, summary || null, item.minutes ?? null, publish];
    let id = existing;
    if (existing) {
      const r = await c.query(`update content_item set title = $2, kind = $3, category = $4, url = $5, body = $6, summary = $7, minutes = $8, published = $9 where id = $1`, [existing, ...vals]);
      if (!r.rowCount) return { ok: false as const, error: "That item's gone. Reload and try again." };
      await c.query("delete from content_audience where content_id = $1", [existing]);
    } else {
      id = uuid();
      await c.query(`insert into content_item (id, coach_id, title, kind, category, url, body, summary, minutes, published)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [id, coach.userId, ...vals]);
    }
    for (const t of tierIds) await c.query("insert into content_audience (content_id, tier_id) values ($1, $2)", [id, t]);
    return { ok: true as const, id: id! };
  });
}

export async function setContentLive(coach: Who, id: string, on: boolean): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "That item's gone." };
  const n = await asUser(coach, async (c) => (await c.query("update content_item set published = $2 where id = $1", [id, !!on])).rowCount ?? 0);
  return n ? { ok: true } : { ok: false, error: "That item's gone." };
}
