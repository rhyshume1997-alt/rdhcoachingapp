import "server-only";
import { shownAs, storyFor, type StoryCard, type WinKind, type WinSnapshot } from "@/domain/engagement/proof";
import { inTeamWindow, liftingLabCaption, liftingLabLinkProblem, teamWinLine, teamWinProblem, TEAM_MAX, type TeamFeedRow } from "@/domain/engagement/team-wins";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { winsFor } from "./proof";

/**
 * Team wins and Lifting Lab, live.
 *
 * Other clients' wins only ever come through team_feed() in Postgres, which returns no client id or
 * name. A client adds and changes only their own (RLS and the team_win guard); Rhys posts only a win
 * the client said yes to, and can hide anything. Every client choice is kept in `consent`.
 */

type Me = Who & { clientId: string };
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const REFUSED = "That one can't go in Team wins.";
/** Postgres has the last word on what a team win may say (no weight change, phone numbers or names): false if it refused. */
async function insertWin(c: Tx, sql: string, params: unknown[]): Promise<boolean> {
  await c.query("savepoint tw");
  try {
    await c.query(sql, params);
    return true;
  } catch (e) {
    await c.query("rollback to savepoint tw");
    if ((e as { code?: string }).code === "23514") return false;
    throw e;
  }
}

export interface TeamItem { id: string; line: string; numbers: string | null; mine: boolean; kind: WinKind }

/** The list, as a client sees it: no names, no author. */
export async function teamFeed(who: Me): Promise<TeamItem[]> {
  const today = londonDate();
  const rows = await asUser(who, (c) => all<{ id: string; kind: WinKind; title: string | null; numbers: string | null; from_numbers: string | null; won_on: string; mine: boolean }>(c,
    "select id, kind, title, numbers, from_numbers, to_char(won_on, 'YYYY-MM-DD') won_on, mine from team_feed()"));
  return rows.slice(0, TEAM_MAX).map((r) => {
    const row: TeamFeedRow = { id: r.id, kind: r.kind, title: r.title, numbers: r.numbers, from: r.from_numbers, wonOn: r.won_on, mine: r.mine };
    const { line, numbers } = teamWinLine(row, today);
    return { id: r.id, line, numbers, mine: r.mine, kind: r.kind };
  });
}

export interface MyWin {
  key: string; win: WinSnapshot;
  /** for Lifting Lab: their own words and a story card with their first name */
  caption: string; story: StoryCard;
  team: { id: string; on: boolean; numbers: boolean; hidden: boolean } | null;
  canAdd: boolean;
}

/** Their own wins (worked out fresh from their logs), with where each stands in Team wins. */
export async function myWins(who: Me): Promise<{ wins: MyWin[]; liftingLab: string | null }> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const mine = await winsFor(c, who.clientId, today);
    const rows = await all<{ id: string; source_key: string; show_numbers: boolean; withdrawn: boolean; hidden: boolean }>(c,
      "select id, source_key, show_numbers, withdrawn_at is not null withdrawn, hidden_at is not null hidden from team_win where client_id = $1", [who.clientId]);
    const byKey = new Map(rows.map((r) => [r.source_key, r]));
    const liftingLab = (await one<{ u: string | null }>(c, "select my_lifting_lab() u"))?.u ?? null;
    const first = shownAs("first_name", mine?.name ?? "") ?? "Me";
    const wins = (mine?.wins ?? []).slice(0, 12).map((w): MyWin => {
      const snap: WinSnapshot = { kind: w.kind, title: w.title, big: w.big, ...(w.from ? { from: w.from } : {}), detail: w.detail, date: w.date, text: w.text };
      const t = byKey.get(w.key);
      return {
        key: w.key, win: snap, caption: liftingLabCaption(snap), story: storyFor({ kind: "win", win: snap }, first),
        team: t ? { id: t.id, on: !t.withdrawn, numbers: t.show_numbers, hidden: t.hidden } : null,
        canAdd: inTeamWindow(w.date, today) && !teamWinProblem(w, today),
      };
    });
    return { wins, liftingLab };
  });
}

/** "Add to Team wins": only their own win, worked out again here, never what the browser sent. */
export async function addMyWin(who: Me, winKey: unknown, showNumbers: unknown): Promise<Result<{ id: string }>> {
  if (typeof winKey !== "string" || winKey.length > 200) return { ok: false, error: "That win's gone." };
  const today = londonDate();
  const numbers = showNumbers === true;
  return asUser(who, async (c) => {
    const w = (await winsFor(c, who.clientId, today))?.wins.find((x) => x.key === winKey);
    if (!w) return { ok: false as const, error: "That win's changed. Have another look." };
    const p = teamWinProblem(w, today);
    if (p) return { ok: false as const, error: p };
    const had = await one<{ id: string }>(c, "select id from team_win where client_id = $1 and source_key = $2", [who.clientId, winKey]);
    if (had) {
      await c.query("update team_win set withdrawn_at = null, show_numbers = $2 where id = $1", [had.id, numbers]);
      return { ok: true as const, id: had.id };
    }
    const snap: WinSnapshot = { kind: w.kind, title: w.title, big: w.big, ...(w.from ? { from: w.from } : {}), detail: w.detail, date: w.date, text: w.text };
    const id = uuid();
    // coach_id comes from the client's own row (the guard sets it again, so it can't be anyone else)
    if (!(await insertWin(c, `insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, show_numbers, posted_by)
      values ($1, (select coach_id from client where id = $2), $2, $3, $4, $5, $6, $7, 'client')`,
      [id, who.clientId, winKey, w.kind, JSON.stringify(snap), w.date, numbers]))) return { ok: false as const, error: REFUSED };
    return { ok: true as const, id };
  });
}

/** Take it off, or change whether the numbers show. Their own items only (RLS). */
export async function changeMyTeamWin(who: Me, id: unknown, change: { on?: boolean; numbers?: boolean }): Promise<Result> {
  if (!isUuid(String(id))) return { ok: false, error: "That's gone." };
  return asUser(who, async (c) => {
    const row = await one<{ id: string }>(c, "select id from team_win where id = $1 and client_id = $2", [id, who.clientId]);
    if (!row) return { ok: false as const, error: "That's gone." };
    if (change.on === false) await c.query("update team_win set withdrawn_at = now() where id = $1 and withdrawn_at is null", [id]);
    if (change.on === true) await c.query("update team_win set withdrawn_at = null where id = $1", [id]);
    if (typeof change.numbers === "boolean") await c.query("update team_win set show_numbers = $2 where id = $1", [id, change.numbers]);
    return { ok: true as const };
  });
}

/* ------------------------------ Rhys ------------------------------ */

export interface CoachTeamItem { id: string; clientId: string; name: string; line: string; numbers: string | null; postedBy: "client" | "coach"; hidden: boolean; wonOn: string }

/** What's in Team wins now (last 14 days, not taken off), with names: Rhys knows his clients. */
export async function coachTeamWins(coach: Who): Promise<{ items: CoachTeamItem[]; byWin: Record<string, "on" | "off" | "hidden"> }> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const rows = await all<{ id: string; client_id: string; name: string; kind: WinKind; win: WinSnapshot; show_numbers: boolean; posted_by: "client" | "coach"; hidden: boolean; withdrawn: boolean; won_on: string; source_key: string }>(c, `
      select t.id, t.client_id, cl.preferred_name name, t.kind, t.win, t.show_numbers, t.posted_by, t.hidden_at is not null hidden, t.withdrawn_at is not null withdrawn,
             to_char(t.won_on, 'YYYY-MM-DD') won_on, t.source_key
        from team_win t join client cl on cl.id = t.client_id
       where cl.status <> 'archived' order by t.won_on desc, t.posted_at desc limit 200`);
    // keyed by client and win, so a win the client added themselves shows on Rhys's card too
    const byWin: Record<string, "on" | "off" | "hidden"> = {};
    for (const r of rows) byWin[`${r.client_id}|${r.source_key}`] = r.withdrawn ? "off" : r.hidden ? "hidden" : "on";
    const items = rows.filter((r) => !r.withdrawn && inTeamWindow(r.won_on, today)).map((r) => {
      const { line, numbers } = teamWinLine({
        kind: r.kind, wonOn: r.won_on,
        title: r.kind === "goal" && !r.show_numbers ? null : r.win.title,
        numbers: r.show_numbers || r.kind === "weeks" ? r.win.big : null,
        from: r.show_numbers ? r.win.from ?? null : null,
      }, today);
      return { id: r.id, clientId: r.client_id, name: r.name, line, numbers, postedBy: r.posted_by, hidden: r.hidden, wonOn: r.won_on };
    });
    return { items, byWin };
  });
}

/** Rhys posts a win the client has said yes to. Never with numbers; the client can add them. */
export async function postTeamWin(coach: Who, askId: unknown): Promise<Result<{ id: string }>> {
  if (!isUuid(String(askId))) return { ok: false, error: "That win's gone." };
  const today = londonDate();
  return asUser(coach, async (c) => {
    const a = await one<{ client_id: string; source_key: string; win: WinSnapshot }>(c,
      "select a.client_id, a.source_key, a.win from proof_ask a join proof_usable u on u.id = a.id where a.id = $1 and a.kind = 'win'", [askId]);
    if (!a) return { ok: false as const, error: "Only a win they've said yes to." };
    const p = teamWinProblem(a.win, today);
    if (p) return { ok: false as const, error: p };
    const had = await one<{ withdrawn: boolean }>(c, "select withdrawn_at is not null withdrawn from team_win where client_id = $1 and source_key = $2", [a.client_id, a.source_key]);
    if (had) return { ok: false as const, error: had.withdrawn ? "They've taken that one off Team wins." : "It's already in Team wins." };
    const id = uuid();
    if (!(await insertWin(c, "insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by, ask_id) values ($1, $2, $3, $4, $5, $6, $7, 'coach', $8)",
      [id, coach.userId, a.client_id, a.source_key, a.win.kind, JSON.stringify(a.win), a.win.date, askId]))) return { ok: false as const, error: REFUSED };
    return { ok: true as const, id };
  });
}

export async function hideTeamWin(coach: Who, id: unknown, hidden: boolean): Promise<Result> {
  if (!isUuid(String(id))) return { ok: false, error: "That's gone." };
  const n = await asUser(coach, async (c) => (await c.query(`update team_win set hidden_at = ${hidden ? "now()" : "null"} where id = $1`, [id])).rowCount ?? 0);
  return n ? { ok: true } : { ok: false, error: "That's gone." };
}

export async function saveLiftingLabLink(coach: Who, raw: string): Promise<Result> {
  const url = String(raw ?? "").trim();
  if (url) {
    const p = liftingLabLinkProblem(url);
    if (p) return { ok: false, error: p };
  }
  await asUser(coach, (c) => c.query(`insert into proof_setting (coach_id, lifting_lab_url, updated_at) values ($1, $2, now())
    on conflict (coach_id) do update set lifting_lab_url = excluded.lifting_lab_url, updated_at = now()`, [coach.userId, url || null]));
  return { ok: true };
}
