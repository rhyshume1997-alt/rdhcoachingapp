import "server-only";
import {
  askStatus, askSuggestions, captionFor, isUsable, normaliseReviewLink, proofWins, reviewLinkProblem, shownAs, storyFor, winProblem, TESTIMONIAL_USES, WIN_USES,
  type AskKind, type AskSuggestion, type ClientLog, type ClientProofFacts, type ProofExercise, type ProofGoal, type ProofSet, type ProofStatus,
  type ProofUse, type ProofWin, type StoryCard, type WinSnapshot,
} from "@/domain/engagement/proof";
import type { LoadingConvention } from "@/domain/training/types";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";

/**
 * Proof, live. Rhys sees wins worked out from his clients' logs, suggestions for when to ask for a
 * few words or a Google review, and what each client has said he can use. Everything is read as
 * Rhys through RLS; a client only ever reads and answers their own asks (proof_ask policies).
 * Nothing is usable without the client's yes (the proof_usable view), and taking it back hides it
 * straight away. Suggestions are worked out fresh each time; only "not now" is stored.
 */

type Me = Who & { clientId: string };
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const iso = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const londonDay = (col: string) => `to_char((${col} at time zone 'Europe/London')::date, 'YYYY-MM-DD')`;

interface AskRow {
  id: string; client_id: string; name: string; kind: AskKind; source_key: string; win: WinSnapshot | null; review_url: string | null;
  asked_at: string; answered_at: string | null; quote: string | null; stars: number | null; use: ProofUse | null; withdrawn_at: string | null; usable: boolean;
}

export interface AskView {
  id: string; clientId: string; name: string; kind: AskKind; sourceKey: string; status: ProofStatus; askedAt: string; answeredAt: string | null;
  win: WinSnapshot | null; quote: string | null; stars: number | null; use: ProofUse | null;
  /** only when usable: how they're named, a caption and the story card */
  usable: { who: string | null; caption: string; story: StoryCard } | null;
}

export interface ProofBoard {
  today: string;
  reviewUrl: string | null;
  liftingLabUrl: string | null;
  clients: { id: string; name: string; joined: boolean }[];
  suggestions: AskSuggestion[];
  wins: (ProofWin & { name: string; joined: boolean; ask: { id: string; status: ProofStatus } | null })[];
  asks: AskView[];
}

/* ------------------------------ reading the logs ------------------------------ */

/** Every non-archived client's wins, from their logged sets, goals and sessions. One query per kind, not per client. */
async function readLogs(c: Tx, today: string): Promise<{ clients: (ClientProofFacts & { joined: boolean })[]; logs: Map<string, ClientLog> }> {
  const clients = await all<{ id: string; name: string; joined: boolean; started: string | null; first: string | null }>(c, `
    select cl.id, cl.preferred_name name, cl.user_id is not null joined, to_char(cl.started_on, 'YYYY-MM-DD') started,
           (select ${londonDay("min(s.started_at)")} from workout_session s where s.client_id = cl.id and s.status <> 'abandoned') first
      from client cl where cl.status <> 'archived' order by cl.preferred_name`);
  const ids = clients.map((x) => x.id);
  // completed sets on finished sessions (never a thrown-away or unfinished one); warm-ups and technique sets are left out in the domain rules
  const sets = await all<{ id: string; client_id: string; exercise_id: string; d: string; type: string; load: number | null; reps: number | null }>(c, `
    select l.id, l.client_id, l.exercise_id, ${londonDay("s.started_at")} d, l.type::text type, l.load_kg::float8 load, l.reps
      from logged_set l join workout_session s on s.id = l.session_id
     where l.client_id = any($1::uuid[]) and l.completed_at is not null and s.status = 'finished' and l.reps > 0
     order by s.started_at, l.position limit 200000`, [ids]);
  const exIds = [...new Set(sets.map((s) => s.exercise_id))];
  const exRows = await all<{ id: string; name: string; loading: LoadingConvention }>(c, "select id, name, loading::text loading from exercise where id = any($1::uuid[])", [exIds]);
  const exercises: Record<string, ProofExercise> = Object.fromEntries(exRows.map((e) => [e.id, e]));
  const goals = await all<{ id: string; client_id: string; label: string; exercise_id: string; target: number; reps: number; set_on: string }>(c, `
    select id, client_id, label, exercise_id, target_kg::float8 target, reps, ${londonDay("set_at")} set_on from client_goal
     where client_id = any($1::uuid[]) and kind = 'lift' and status = 'agreed' and archived_at is null
       and exercise_id is not null and target_kg is not null and reps is not null`, [ids]);
  const days = await all<{ client_id: string; d: string }>(c, `
    select distinct client_id, ${londonDay("started_at")} d from workout_session where client_id = any($1::uuid[]) and status = 'finished'`, [ids]);
  // planned sessions a week: Rhys's training days in their targets, else the workouts in their programme
  const planned = await all<{ client_id: string; n: number }>(c, `
    select cl.id client_id, coalesce(nullif((select d.days_per_week from nutrition_target_version v join nutrition_day_target d on d.version_id = v.id and d.day_type = 'training'
                                    where v.client_id = cl.id and v.status = 'published' limit 1), 0),
                           (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
                              join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)) n
      from client cl where cl.id = any($1::uuid[])`, [ids]);

  const logs = new Map<string, ClientLog>();
  for (const cl of clients) logs.set(cl.id, { clientId: cl.id, sets: [], exercises, goals: [], sessionDays: [], plannedPerWeek: 0 });
  for (const s of sets) logs.get(s.client_id)?.sets.push({ id: s.id, exerciseId: s.exercise_id, date: s.d, type: (s.type === "working" ? "straight" : s.type) as ProofSet["type"], loadKg: s.load, reps: s.reps });
  for (const g of goals) logs.get(g.client_id)?.goals.push({ id: g.id, title: g.label, exerciseId: g.exercise_id, targetKg: g.target, reps: g.reps, setOn: g.set_on } satisfies ProofGoal);
  for (const d of days) logs.get(d.client_id)?.sessionDays.push(d.d);
  for (const p of planned) { const l = logs.get(p.client_id); if (l) l.plannedPerWeek = p.n ?? 0; }

  return {
    logs,
    clients: clients.map((cl) => ({ clientId: cl.id, name: cl.name, joined: cl.joined, startedOn: cl.started, firstActivity: cl.first, wins: proofWins(logs.get(cl.id)!, today) })),
  };
}

const ASK_SQL = `
  select a.id, a.client_id, cl.preferred_name name, a.kind, a.source_key, a.win, a.review_url, ${iso("a.asked_at")} asked_at, ${iso("a.answered_at")} answered_at,
         a.quote, a.stars, a.use, ${iso("a.withdrawn_at")} withdrawn_at, exists (select 1 from proof_usable u where u.id = a.id) usable
    from proof_ask a join client cl on cl.id = a.client_id`;

function toView(r: AskRow): AskView {
  const status = askStatus({ kind: r.kind, answeredAt: r.answered_at, use: r.use, withdrawnAt: r.withdrawn_at });
  // the view, not the row, decides what's usable: a yes that hasn't been taken back
  const ok = r.usable && isUsable(r.use) && status === "yes";
  const item = r.kind === "win" && r.win ? { kind: "win" as const, win: r.win } : r.kind === "testimonial" && r.quote ? { kind: "testimonial" as const, quote: r.quote } : null;
  const who = shownAs(r.use, r.name);
  return {
    id: r.id, clientId: r.client_id, name: r.name, kind: r.kind, sourceKey: r.source_key, status, askedAt: r.asked_at, answeredAt: r.answered_at,
    win: r.win, quote: r.quote, stars: r.stars, use: r.use,
    usable: ok && item ? { who, caption: captionFor(item, who), story: storyFor(item, who) } : null,
  };
}

/** One person's wins, read through RLS as whoever's asking (a client only ever gets their own). */
export async function winsFor(c: Tx, clientId: string, today: string): Promise<{ name: string; wins: ProofWin[] } | null> {
  const { clients } = await readLogs(c, today);
  const me = clients.find((x) => x.clientId === clientId);
  return me ? { name: me.name, wins: me.wins } : null;
}

/* ------------------------------ Rhys ------------------------------ */

export async function proofBoard(coach: Who): Promise<ProofBoard> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const { clients } = await readLogs(c, today);
    const asks = (await all<AskRow>(c, `${ASK_SQL} where cl.status <> 'archived' order by a.asked_at desc limit 500`)).map(toView);
    const dismissed = new Set((await all<{ key: string }>(c, "select key from proof_dismissed")).map((r) => r.key));
    const set = await one<{ review_url: string | null; lifting_lab_url: string | null }>(c, "select review_url, lifting_lab_url from proof_setting where coach_id = $1", [coach.userId]);
    const reviewUrl = set?.review_url ?? null;
    const suggestions = askSuggestions(clients, {
      today, dismissed, reviewLink: Boolean(reviewUrl),
      asks: asks.map((a) => ({ clientId: a.clientId, kind: a.kind, askedAt: a.askedAt, open: a.status === "asked" })),
    });
    const winAsk = new Map(asks.filter((a) => a.kind === "win").map((a) => [`${a.clientId}|${a.sourceKey}`, { id: a.id, status: a.status }]));
    const wins = clients.flatMap((cl) => cl.wins.map((w) => ({ ...w, name: cl.name, joined: cl.joined, ask: winAsk.get(`${cl.clientId}|${w.key}`) ?? null })))
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    return { today, reviewUrl, liftingLabUrl: set?.lifting_lab_url ?? null, clients: clients.map((x) => ({ id: x.clientId, name: x.name, joined: x.joined })), suggestions, wins, asks };
  });
}

/** For the count on Rhys's Today. */
export async function proofSuggestionCount(coach: Who): Promise<number> {
  return (await proofBoard(coach)).suggestions.length;
}

export async function saveReviewLink(coach: Who, raw: string): Promise<Result> {
  const typed = String(raw ?? "").trim();
  if (typed) {
    const p = reviewLinkProblem(typed);
    if (p) return { ok: false, error: p };
  }
  // stored as the browser would write it (host in lower case, no :443, no #), the form Postgres checks
  const url = typed ? normaliseReviewLink(typed) : null;
  try {
    await asUser(coach, (c) => c.query(`insert into proof_setting (coach_id, review_url, updated_at) values ($1, $2, now())
      on conflict (coach_id) do update set review_url = excluded.review_url, updated_at = now()`, [coach.userId, url]));
  } catch (e) {
    if ((e as { code?: string }).code === "23514") return { ok: false, error: "That link can't be saved. Copy the review link from your Business Profile and paste it again." };
    throw e;
  }
  return { ok: true };
}

const SUGGESTION_KEY = /^(testimonial|review):[0-9a-f-]{36}:[\w:.-]{1,150}$/;

export async function dismissSuggestion(coach: Who, key: string): Promise<Result> {
  if (!SUGGESTION_KEY.test(String(key))) return { ok: false, error: "That suggestion's gone." };
  const clientId = key.split(":")[1]!;
  const ok = await asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return false;
    await c.query("insert into proof_dismissed (coach_id, client_id, key) values ($1, $2, $3) on conflict do nothing", [coach.userId, clientId, key]);
    return true;
  });
  return ok ? { ok: true } : { ok: false, error: "That suggestion's gone." };
}

/** Undo for "Not now": the suggestion can show again. Same RLS as hiding it. */
export async function undismissSuggestion(coach: Who, key: string): Promise<Result> {
  if (!SUGGESTION_KEY.test(String(key))) return { ok: false, error: "That suggestion's gone." };
  const clientId = key.split(":")[1]!;
  const ok = await asUser(coach, async (c) => {
    const r = await c.query("delete from proof_dismissed where coach_id = $1 and client_id = $2 and key = $3", [coach.userId, clientId, key]);
    return (r.rowCount ?? 0) > 0;
  });
  return ok ? { ok: true } : { ok: false, error: "That suggestion's gone." };
}

async function canAsk(c: Tx, clientId: string): Promise<string | null> {
  const cl = await one<{ joined: boolean; status: string }>(c, "select user_id is not null joined, status::text status from client where id = $1", [clientId]);
  if (!cl || cl.status === "archived") return "Pick a client.";
  if (!cl.joined) return "They're not in the app yet, so there's nowhere to ask.";
  return null;
}

/**
 * Rhys taps Ask. For a few words or a review the source is a suggestion's key, or "manual" when
 * Rhys picks someone himself. Returns the ask's id, for the client's notification.
 */
export async function askFor(coach: Who, clientId: string, kind: "testimonial" | "review", source: string): Promise<Result<{ id: string }>> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  const key = source === "manual" ? `manual:${londonDate()}` : String(source);
  if (key !== `manual:${londonDate()}` && !(SUGGESTION_KEY.test(key) && key.startsWith(`${kind}:${clientId}:`))) return { ok: false, error: "That suggestion's gone." };
  return asUser(coach, async (c) => {
    const no = await canAsk(c, clientId);
    if (no) return { ok: false as const, error: no };
    let review: string | null = null;
    if (kind === "review") {
      review = (await one<{ review_url: string | null }>(c, "select review_url from proof_setting where coach_id = $1", [coach.userId]))?.review_url ?? null;
      if (!review) return { ok: false as const, error: "Save your Google review link first." };
    }
    if (await one(c, "select 1 from proof_ask where client_id = $1 and kind = $2 and answered_at is null", [clientId, kind])) {
      return { ok: false as const, error: "You've already asked. It's waiting for them." };
    }
    const id = uuid();
    await c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key, review_url) values ($1, $2, $3, $4, $5, $6)", [id, coach.userId, clientId, kind, key, review]);
    return { ok: true as const, id };
  });
}

/** Asking to use a win. The win is worked out again from the logs here: what the client sees is a real set, never what the browser sent. */
export async function askToUseWin(coach: Who, clientId: string, winKey: string): Promise<Result<{ id: string }>> {
  if (!isUuid(clientId) || typeof winKey !== "string" || winKey.length > 200) return { ok: false, error: "That win's gone." };
  const today = londonDate();
  return asUser(coach, async (c) => {
    const no = await canAsk(c, clientId);
    if (no) return { ok: false as const, error: no };
    const { clients } = await readLogs(c, today);
    const w = clients.find((x) => x.clientId === clientId)?.wins.find((x) => x.key === winKey);
    if (!w) return { ok: false as const, error: "That win's changed. Have another look." };
    if (winProblem(w)) return { ok: false as const, error: winProblem(w)! };
    if (await one(c, "select 1 from proof_ask where client_id = $1 and kind = 'win' and source_key = $2", [clientId, winKey])) return { ok: false as const, error: "You've already asked about that one." };
    const snap: WinSnapshot = { kind: w.kind, title: w.title, big: w.big, ...(w.from ? { from: w.from } : {}), detail: w.detail, date: w.date, text: w.text };
    const id = uuid();
    await c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key, win) values ($1, $2, $3, 'win', $4, $5)", [id, coach.userId, clientId, winKey, JSON.stringify(snap)]);
    return { ok: true as const, id };
  });
}

/* ------------------------------ the client ------------------------------ */

export interface MyAsk {
  id: string; kind: AskKind; askedAt: string; answeredAt: string | null; status: ProofStatus;
  win: WinSnapshot | null; quote: string | null; stars: number | null; use: ProofUse | null; reviewUrl: string | null;
}

/** Their own asks only: RLS shows nobody else's, and nothing says who else was asked. */
export async function myAsks(who: Me): Promise<MyAsk[]> {
  return asUser(who, async (c) => (await all<AskRow>(c, `
    select a.id, a.client_id, '' name, a.kind, a.source_key, a.win, a.review_url, ${iso("a.asked_at")} asked_at, ${iso("a.answered_at")} answered_at,
           a.quote, a.stars, a.use, ${iso("a.withdrawn_at")} withdrawn_at, false usable
      from proof_ask a where a.client_id = $1 order by a.answered_at is not null, a.asked_at desc limit 100`, [who.clientId])).map((r) => ({
    id: r.id, kind: r.kind, askedAt: r.asked_at, answeredAt: r.answered_at, status: askStatus({ kind: r.kind, answeredAt: r.answered_at, use: r.use, withdrawnAt: r.withdrawn_at }),
    win: r.win, quote: r.quote, stars: r.stars, use: r.use, reviewUrl: r.kind === "review" ? r.review_url : null,
  })));
}

export async function openAskCount(who: Me): Promise<number> {
  return asUser(who, async (c) => (await one<{ n: number }>(c, "select count(*)::int n from proof_ask where client_id = $1 and answered_at is null", [who.clientId]))?.n ?? 0);
}

export interface Answer { quote?: unknown; stars?: unknown; use?: unknown }

/** The client answers, once. Returns their coach and name so Rhys can be told (never what they said). */
export async function answerAsk(who: Me, id: string, a: Answer): Promise<Result<{ coachId: string; name: string }>> {
  if (!isUuid(id)) return { ok: false, error: "That's already answered." };
  return asUser(who, async (c) => {
    const ask = await one<{ kind: AskKind; coach_id: string; name: string }>(c, `
      select a.kind, a.coach_id, cl.preferred_name name from proof_ask a join client cl on cl.id = a.client_id
       where a.id = $1 and a.client_id = $2 and a.answered_at is null`, [id, who.clientId]);
    if (!ask) return { ok: false as const, error: "That's already answered." };
    if (ask.kind === "testimonial") {
      const quote = String(a.quote ?? "").trim();
      const stars = a.stars == null || a.stars === "" ? null : Number(a.stars);
      if (!quote) return { ok: false as const, error: "Write a few words first." };
      if (quote.length > 600) return { ok: false as const, error: "Keep it under 600 characters." };
      if (stars !== null && !(Number.isInteger(stars) && stars >= 1 && stars <= 5)) return { ok: false as const, error: "Pick 1 to 5 stars, or none." };
      if (!TESTIMONIAL_USES.includes(a.use as never)) return { ok: false as const, error: "Pick what Rhys can do with it." };
      await c.query("update proof_ask set quote = $2, stars = $3, use = $4 where id = $1", [id, quote, stars, a.use]);
    } else if (ask.kind === "win") {
      if (!WIN_USES.includes(a.use as never)) return { ok: false as const, error: "Pick one." };
      await c.query("update proof_ask set use = $2 where id = $1", [id, a.use]);
    } else {
      await c.query("update proof_ask set answered_at = now() where id = $1", [id]);
    }
    return { ok: true as const, coachId: ask.coach_id, name: ask.name };
  });
}

/** Change or take back what Rhys can use. Taking it back hides it from Rhys straight away. */
export async function changeUse(who: Me, id: string, use: unknown): Promise<Result<{ coachId: string; name: string; changed: boolean }>> {
  if (!isUuid(id)) return { ok: false, error: "That's gone." };
  return asUser(who, async (c) => {
    const ask = await one<{ kind: AskKind; coach_id: string; name: string; use: ProofUse | null }>(c, `
      select a.kind, a.coach_id, cl.preferred_name name, a.use from proof_ask a join client cl on cl.id = a.client_id
       where a.id = $1 and a.client_id = $2 and a.answered_at is not null and a.kind in ('testimonial', 'win')`, [id, who.clientId]);
    if (!ask) return { ok: false as const, error: "That's gone." };
    const allowed: ProofUse[] = ask.kind === "testimonial" ? TESTIMONIAL_USES : WIN_USES;
    if (!allowed.includes(use as ProofUse)) return { ok: false as const, error: "Pick one." };
    if (use !== ask.use) await c.query("update proof_ask set use = $2 where id = $1", [id, use]);
    return { ok: true as const, coachId: ask.coach_id, name: ask.name, changed: use !== ask.use };
  });
}
