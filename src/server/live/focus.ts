import "server-only";
import { checkFocus, focusEnd, type DayState, type FocusInput, type FocusKind, type FocusOptions, type FocusView } from "@/domain/coaching/published-focus";
import { TOLERANCE } from "@/domain/nutrition/meal-plans";
import { weekdayOf } from "@/domain/coaching/plans";
import { addDays } from "@/domain/engagement/motivation";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { habitsFor } from "./questions";

/** Published focuses: written by Rhys with a reply, read by the one client it's for (RLS). */

interface Row { clientId: string; body: string; kind: FocusKind; ref: string | null; target: number | null; loomAt: number | null; from: string }
const COLS = `f.client_id "clientId", f.body, f.kind, f.ref, f.target, f.loom_at "loomAt", to_char(f.starts_on, 'YYYY-MM-DD') "from"`;

/** Inside the reply's own transaction, so a reply never goes without the focus that was previewed with it. Null takes it down. */
export async function writeFocus(c: Tx, checkinId: string, clientId: string, focus: FocusInput | null): Promise<string | null> {
  if (!focus) { await c.query("delete from published_focus where checkin_id = $1", [checkinId]); return null; }
  const r = checkFocus(focus);
  if (!r.ok) return r.error;
  const f = r.focus;
  if (f.kind === "habit" || f.kind === "workout" || f.kind === "protein") {
    const o = await options(c, clientId);
    if (f.kind === "habit" && !o.habits.some((h) => h.id === f.ref)) return "That habit isn't on their plan. Pick another.";
    if (f.kind === "workout" && !o.workouts.includes(f.ref!)) return "That workout isn't on their programme. Pick another.";
    if (f.kind === "protein" && !o.protein) return "They've no protein target yet. Set their food targets first.";
  }
  if (f.loomAt != null && !(await one(c, "select 1 from checkin where id = $1 and reply_extras ? 'loom'", [checkinId]))) return "There's no video with this reply, so take the video time out.";
  // changing the words later doesn't restart the seven days
  await c.query(`insert into published_focus (checkin_id, client_id, body, kind, ref, target, loom_at, starts_on) values ($1, $2, $3, $4, $5, $6, $7, $8)
    on conflict (checkin_id) do update set body = excluded.body, kind = excluded.kind, ref = excluded.ref, target = excluded.target, loom_at = excluded.loom_at`,
    [checkinId, clientId, f.body, f.kind, f.ref, f.target, f.loomAt, londonDate()]);
  return null;
}

async function options(c: Tx, clientId: string): Promise<FocusOptions> {
  const habits = (await habitsFor(c, clientId))?.body ?? [];
  const workouts = await all<{ title: string }>(c, `
    select t.title from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
      join programme p on p.id = v.programme_id and p.active where p.client_id = $1 order by t.position`, [clientId]);
  const protein = await one(c, "select 1 from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id where v.client_id = $1 and v.status = 'published' and d.protein_g > 0 limit 1", [clientId]);
  return { habits: habits.map(({ id, label }) => ({ id, label })), workouts: [...new Set(workouts.map((w) => w.title))], protein: !!protein };
}
export async function focusOptions(coach: Who, clientId: string): Promise<FocusOptions> {
  if (!isUuid(clientId)) return { habits: [], workouts: [], protein: false };
  return asUser(coach, (c) => options(c, clientId));
}

/** `asOf` is the last day that counts: today, or the day the next check-in was sent. `open` leaves that day out until it's hit. */
async function view(c: Tx, r: Row, asOf: string, open: boolean): Promise<FocusView> {
  const to = focusEnd(r.from), last = asOf < to ? asOf : to, days = Array.from({ length: 7 }, (_, i) => addDays(r.from, i));
  const base = { body: r.body, kind: r.kind, ref: r.ref, target: r.target, loomAt: r.loomAt, from: r.from, to };
  const span = [r.clientId, r.from, last];
  const at = new Map<string, DayState>();
  let href: string | null = null, action: string | null = null, gone = false;
  if (r.kind === "sessions" || r.kind === "workout") {
    const rows = await all<{ d: string; done: boolean }>(c, `
      select to_char((s.started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d, s.status = 'finished' done
        from workout_session s left join workout_template t on t.id = s.workout_template_id
       where s.client_id = $1 and (s.started_at at time zone 'Europe/London')::date between $2::date and $3::date
         and (s.status = 'finished' or exists (select 1 from logged_set l where l.session_id = s.id and l.completed_at is not null))
         and ($4::text is null or coalesce(t.title, s.title_snapshot) = $4)`, [...span, r.ref]);
    for (const x of rows) if (at.get(x.d) !== "hit") at.set(x.d, x.done ? "hit" : "part");
    href = "/app/train"; action = "Open your training";
    if (r.kind === "workout") {
      const w = await one<{ id: string }>(c, `select t.id from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
        join programme p on p.id = v.programme_id and p.active where p.client_id = $1 and t.title = $2 order by t.position limit 1`, [r.clientId, r.ref]);
      if (w) { href = `/app/workout/${w.id}`; action = `Open ${r.ref}`; } else gone = true;
    }
  } else if (r.kind === "habit") {
    const h = (await habitsFor(c, r.clientId))?.body.find((x) => x.id === r.ref);
    if (!h) gone = true;
    else {
      const rows = await all<{ d: string; done: boolean; wrote: boolean }>(c, `
        select to_char(day, 'YYYY-MM-DD') d, done, value is not null wrote from habit_log where client_id = $1 and habit_key = $4 and day between $2 and $3`, [...span, r.ref]);
      const closed = await all<{ d: string }>(c, "select to_char(day, 'YYYY-MM-DD') d from habit_day_done where client_id = $1 and day between $2 and $3", span);
      for (const d of days) {
        const x = rows.find((y) => y.d === d);
        // a number under the target, or a day they finished with this one left unticked, is an answer. Nothing at all isn't
        if (x?.done) at.set(d, "hit");
        else if (h.days.length && !h.days.includes(weekdayOf(d))) at.set(d, "off");
        else if (x?.wrote || closed.some((y) => y.d === d)) at.set(d, "short");
      }
      href = "/app#habits"; action = "Open your habits";
    }
  } else if (r.kind === "food" || r.kind === "protein") {
    const rows = await all<{ d: string; protein: number | null; closed: boolean; target: number | null }>(c, `
      select to_char(n.day, 'YYYY-MM-DD') d, n.protein_g::float8 protein,
             exists (select 1 from food_day_done f where f.client_id = n.client_id and f.day = n.day) closed,
             (select t.protein_g::float8 from nutrition_day_target t join nutrition_target_version v on v.id = t.version_id and v.status = 'published'
               where v.client_id = n.client_id and t.day_type::text = case when exists (select 1 from workout_session s where s.client_id = n.client_id and s.status = 'finished'
                 and (s.started_at at time zone 'Europe/London')::date = n.day) then 'training' else 'rest' end limit 1) target
        from nutrition_log n where n.client_id = $1 and n.day between $2 and $3 and (n.protein_g is not null or n.carbs_g is not null or n.fat_g is not null or n.kcal is not null)`, span);
    for (const x of rows) at.set(x.d, r.kind === "food" || (x.protein != null && x.target != null && x.protein >= x.target - TOLERANCE.protein) ? "hit" : x.closed && x.protein != null && x.target != null ? "short" : "part");
    href = "/app/food"; action = "Open your food";
  }
  return {
    ...base, href, action, ...(gone && { gone }),
    days: days.map((day) => {
      const s = at.get(day);
      return { day, state: day > last ? "todo" : s ?? "none" } as const;
    }).map((d) => (open && d.day === asOf && d.state !== "hit" && d.state !== "off" ? { ...d, state: "todo" as const } : d)),
  };
}

/** What went out with these replies. A client's transaction only ever sees their own. */
export async function focusesIn(c: Tx, checkinIds: string[]): Promise<Record<string, FocusView>> {
  if (!checkinIds.length) return {};
  const rows = await all<Row & { id: string }>(c, `select f.checkin_id id, ${COLS} from published_focus f where f.checkin_id = any($1::uuid[])`, [checkinIds]);
  const out: Record<string, FocusView> = {};
  for (const r of rows) out[r.id] = await view(c, r, londonDate(), true);
  return out;
}

export interface FocusForReview { last: (FocusView & { asOf: string }) | null; now: FocusView | null; options: FocusOptions }
/** For one check-in on Rhys's desk: what was agreed before it, as things stood when it was sent, and what's gone out with it. */
export async function focusForReview(coach: Who, item: { id: string; client: string; due: string; sent: string }): Promise<FocusForReview> {
  return asUser(coach, async (c) => {
    const r = await one<Row>(c, `select ${COLS} from published_focus f join checkin k on k.id = f.checkin_id
      where f.client_id = $1 and k.due_on < $2 and f.starts_on <= $3 order by k.due_on desc limit 1`, [item.client, item.due, item.sent]);
    return { last: r ? { ...(await view(c, r, item.sent, false)), asOf: item.sent } : null, now: (await focusesIn(c, [item.id]))[item.id] ?? null, options: await options(c, item.client) };
  });
}
