import "server-only";
import {workingSets,refs,MAX_SETS} from "./motivation";
import {recordEvents,recordText} from "@/domain/engagement/motivation";
import type {LiftRow} from "@/domain/coaching/review-training";
import {weekdayOf} from "@/domain/coaching/plans";
import {habitReadings} from "./metric-sql";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import type { CheckinTemplate } from "@/domain/coaching/plans";
import { addDays } from "@/domain/coaching/roadmap";
import { offPlanForCheckin, type CheckinOffPlan } from "./off-plan";
import { habitsFor } from "./questions";
import { buildReview, CHART_POINTS, WINDOW_WEEKS, type ReplyExtras, type Review, type ReviewFacts } from "@/domain/coaching/checkin-insights";
import { weekNumbers, type WeekFacts, type WeekNumbers } from "@/domain/coaching/review";

/**
 * "Their last 4 weeks" beside a check-in, and what Rhys attaches to his reply. Everything is worked
 * out from the logs on each request through asUser (RLS), and nothing is stored except the snapshot
 * Rhys chooses to send with a reply.
 */

export interface PhotoSet { checkinId: string; dueOn: string; photos: { slot: string; mediaId: string }[] }
export interface CheckinReview { review: Review; photoSets: PhotoSet[]; offPlan?: CheckinOffPlan }

export interface ReplyAttach {
  numbers?: boolean;
  /** chart ids from the review */
  charts?: string[];
  /** a photo slot and the check-ins to show it from, oldest first */
  photos?: { slot: string; checkinIds: string[] } | null;
}

const MAX_ATTACHED_CHARTS = 6;

async function facts(c: Tx, checkinId: string): Promise<{ facts: ReviewFacts; clientId: string } | null> {
  const k = await one<{ client_id: string; due: string; sent: string; started: string; tier_id: string | null }>(c, `
    select k.client_id, to_char(k.due_on, 'YYYY-MM-DD') due,
           to_char((coalesce(k.submitted_at, now()) at time zone 'Europe/London')::date, 'YYYY-MM-DD') sent,
           to_char(coalesce(cl.started_on, (cl.created_at at time zone 'Europe/London')::date), 'YYYY-MM-DD') started, cl.tier_id
      from checkin k join client cl on cl.id = k.client_id where k.id = $1 and k.status = 'submitted'`, [checkinId]);
  if (!k) return null;
  const cid = k.client_id;
  const end = k.sent;
  const from12 = addDays(end, -(CHART_POINTS * 7 - 1));
  const from8 = addDays(end, -(WINDOW_WEEKS * 2 * 7 - 1));

  const planned = await one<{ n: number }>(c, `
    select least(7, coalesce(
      nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = $1 and d.day_type = 'training' limit 1), 0),
      (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = $1)))::int n`, [cid]);
  const pref = await one<{ td: number[] }>(c, "select training_days td from notification_pref where client_id = $1", [cid]);
  const sessionDates = (await all<{ d: string }>(c, `
    select to_char((started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d from workout_session
     where client_id = $1 and status = 'finished' and started_at >= $2::date - 1 and started_at < $3::date + 2`, [cid, from8, end]))
    .map((r) => r.d).filter((d) => d >= from8 && d <= end);
  // the habits this client actually has: their tier's list with Rhys's changes for them
  const habits = k.tier_id ? (await habitsFor(c, cid))?.body ?? [] : [];
  const habitDone = await all<{ day: string; key: string }>(c,
    "select to_char(day, 'YYYY-MM-DD') \"day\", habit_key \"key\" from habit_log where client_id = $1 and done and day between $2 and $3", [cid, from12, end]);
  const tpl = k.tier_id ? await one<{ body: CheckinTemplate }>(c, "select body from checkin_template_version where tier_id = $1 and status = 'published'", [k.tier_id]) : null;
  const checkins = await all<{ id: string; dueOn: string; sentOn: string | null; answers: Record<string, unknown> | null; template: CheckinTemplate }>(c, `
    select k.id, to_char(k.due_on, 'YYYY-MM-DD') "dueOn", to_char((k.submitted_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "sentOn", k.answers, v.body template
      from checkin k join checkin_template_version v on v.id = k.template_version_id
     where k.client_id = $1 and k.status = 'submitted' and k.due_on <= $2 order by k.due_on desc limit $3`, [cid, k.due, CHART_POINTS]);
  // exercise_id is what they actually did; substituted_from is only where a swap came from
  const sets = await all<{ exerciseId: string; name: string; type: string; loadKg: number | null; reps: number | null; day: string }>(c, `
    select l.exercise_id "exerciseId", e.name, l.type::text "type", l.load_kg::float8 "loadKg", l.reps,
           to_char((l.completed_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "day"
      from logged_set l join exercise e on e.id = l.exercise_id join workout_session s on s.id = l.session_id and s.status = 'finished'
     where l.client_id = $1 and l.completed_at is not null and l.completed_at >= $2::date - 1 and l.completed_at < $3::date + 2`, [cid, from8, end]);
  const sleep = await all<{ day: string; hours: number }>(c,
    "select to_char(day, 'YYYY-MM-DD') \"day\", sleep_hours::float8 hours from body_metric where client_id = $1 and sleep_hours is not null and day between $2 and $3", [cid, from12, end]);

  return {
    clientId: cid,
    facts: {
      end, dueOn: k.due, startedOn: k.started, plannedPerWeek: planned?.n ?? 0, trainingDays: pref?.td ?? [],
      sessionDates, habits, habitDone, checkinDueDay: tpl?.body.dueDay ?? null, checkins, sets, sleep,
    },
  };
}

async function photoSets(c: Tx, clientId: string, dueOn: string): Promise<PhotoSet[]> {
  return all<PhotoSet>(c, `
    select k.id "checkinId", to_char(k.due_on, 'YYYY-MM-DD') "dueOn",
           json_agg(json_build_object('slot', m.pose, 'mediaId', m.id) order by m.created_at) photos
      from checkin k join media m on m.checkin_id = k.id and m.deleted_at is null and m.pose is not null and m.owner_client_id = k.client_id
     where k.client_id = $1 and k.status = 'submitted' and k.due_on <= $2
     group by k.id, k.due_on order by k.due_on limit 104`, [clientId, dueOn]);
}

/** The review for one check-in, as Rhys sees it. Null if it isn't his client's. */
export async function checkinReview(coach: Who, checkinId: string): Promise<CheckinReview | null> {
  if (!isUuid(checkinId)) return null;
  return asUser(coach, async (c) => {
    const f = await facts(c, checkinId);
    if (!f) return null;
    return { review: buildReview(f.facts), photoSets: await photoSets(c, f.clientId, f.facts.dueOn), offPlan: await offPlanForCheckin(c, f.clientId, f.facts.end) };
  });
}

/** Reviews for several check-ins at once (Rhys's Check-ins page), on one connection. */
export async function checkinReviews(coach: Who, checkinIds: string[]): Promise<Map<string, CheckinReview | null>> {
  const out = new Map<string, CheckinReview | null>();
  const ids = checkinIds.filter(isUuid);
  if (!ids.length) return out;
  await asUser(coach, async (c) => {
    for (const id of ids) {
      const f = await facts(c, id);
      out.set(id, f ? { review: buildReview(f.facts), photoSets: await photoSets(c, f.clientId, f.facts.dueOn), offPlan: await offPlanForCheckin(c, f.clientId, f.facts.end) } : null);
    }
  });
  return out;
}

/**
 * Builds the snapshot Rhys attaches to a reply, inside his reply's transaction. Numbers and charts
 * are recomputed here; photos must be this client's own check-in photos in the slot he picked.
 */
export async function buildReplyExtras(c: Tx, checkinId: string, attach: ReplyAttach): Promise<ReplyExtras | null> {
  const want = { numbers: !!attach.numbers, charts: (attach.charts ?? []).filter((x) => typeof x === "string").slice(0, MAX_ATTACHED_CHARTS), photos: attach.photos ?? null };
  if (!want.numbers && !want.charts.length && !want.photos) return null;
  const f = await facts(c, checkinId);
  if (!f) return null;
  const out: ReplyExtras = {};
  if (want.numbers || want.charts.length) {
    const r = buildReview(f.facts);
    if (want.numbers) out.numbers = { from: r.from, to: r.to, sessions: r.sessions, habits: r.habits, checkins: r.checkins, lifts: r.lifts };
    const charts = r.charts.filter((ch) => want.charts.includes(ch.id));
    if (charts.length) out.charts = charts;
  }
  if (want.photos && typeof want.photos.slot === "string" && Array.isArray(want.photos.checkinIds)) {
    const ids = [...new Set(want.photos.checkinIds.filter(isUuid))].slice(0, 2);
    const sets = (await photoSets(c, f.clientId, f.facts.dueOn)).filter((s) => ids.includes(s.checkinId));
    const items = sets.flatMap((s) => {
      const p = s.photos.find((x) => x.slot === want.photos!.slot);
      return p ? [{ mediaId: p.mediaId, dueOn: s.dueOn }] : [];
    });
    if (items.length) out.photos = { slot: want.photos.slot.slice(0, 20), items };
  }
  return Object.keys(out).length ? out : null;
}

/* ------------------------------ the week's numbers strip ------------------------------ */

/** Check-ins on the page that get the strip; the rest get it once they move up the list. */
const MAX_STRIPS = 40;

async function weekFacts(c: Tx, checkinId: string): Promise<WeekFacts | null> {
  const k = await one<{ client_id: string; sent: string; started: string; tier_id: string | null }>(c, `
    select k.client_id, to_char((coalesce(k.submitted_at, now()) at time zone 'Europe/London')::date, 'YYYY-MM-DD') sent,
           to_char(coalesce(cl.started_on, (cl.created_at at time zone 'Europe/London')::date), 'YYYY-MM-DD') started, cl.tier_id
      from checkin k join client cl on cl.id = k.client_id where k.id = $1 and k.status = 'submitted'`, [checkinId]);
  if (!k) return null;
  const cid = k.client_id, end = k.sent;
  // last week too, for the weigh-in average beside this one
  const from = addDays(end, -13), next = addDays(end, 1);
  const planned = await one<{ n: number }>(c, `
    select least(7, coalesce(
      nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = $1 and d.day_type = 'training' limit 1), 0),
      (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = $1)))::int n`, [cid]);
  const sessionDates = (await all<{ d: string }>(c, `
    select to_char((started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d from workout_session
     where client_id = $1 and status = 'finished' and started_at >= $2::date - 1 and started_at < $3::date + 1`, [cid, from, next]))
    .map((r) => r.d).filter((d) => d >= from && d <= end);
  const habits = k.tier_id ? (await habitsFor(c, cid))?.body ?? [] : [];
  const logs = await all<{ day: string; key: string; done: boolean; value: number | null }>(c, `
    select to_char(day, 'YYYY-MM-DD') "day", habit_key "key", done, value::float8 "value" from habit_log
     where client_id = $1 and day between $2 and $3`, [cid, from, end]);
  const food = await all<{ day: string; proteinG: number | null; carbsG: number | null; fatG: number | null }>(c, `
    select to_char(day, 'YYYY-MM-DD') "day", protein_g "proteinG", carbs_g "carbsG", fat_g "fatG" from nutrition_log where client_id = $1 and day between $2 and $3`, [cid, from, end]);
  const tg = await all<{ dayType: string; proteinG: number; carbsG: number; fatG: number }>(c, `
    select d.day_type "dayType", d.protein_g "proteinG", d.carbs_g "carbsG", d.fat_g "fatG"
      from nutrition_target_version v join nutrition_day_target d on d.version_id = v.id where v.status = 'published' and v.client_id = $1`, [cid]);
  const t = (k: string) => { const x = tg.find((y) => y.dayType === k); return { proteinG: x?.proteinG ?? 0, carbsG: x?.carbsG ?? 0, fatG: x?.fatG ?? 0 }; };
  const steps: Record<string, number> = {};
  for (const r of await all<{ d: string; s: number }>(c,
    "select to_char(day, 'YYYY-MM-DD') d, steps s from body_metric where client_id = $1 and steps is not null and day between $2 and $3", [cid, from, end])) steps[r.d] = r.s;
  return {
    end, startedOn: k.started, plannedPerWeek: planned?.n ?? 0, sessionDates, habits,
    habitDone: logs.filter((l) => l.done).map(({ day, key }) => ({ day, key })),
    habitValues: logs.filter((l): l is typeof l & { value: number } => l.value != null).map(({ day, key, value }) => ({ day, key, value })),
    food, targets: tg.length ? { training: t("training"), rest: t("rest") } : null, steps,
  };
}

/** The numbers strip for each check-in, from that client's logs for the week it covers. Rhys only (RLS). */
export async function weekStrips(coach: Who, checkinIds: string[]): Promise<Map<string, WeekNumbers>> {
  const out = new Map<string, WeekNumbers>();
  const ids = checkinIds.filter(isUuid).slice(0, MAX_STRIPS);
  if (!ids.length || coach.role !== "coach") return out;
  await asUser(coach, async (c) => {
    for (const id of ids) {
      const f = await weekFacts(c, id);
      if (f) out.set(id, weekNumbers(f));
    }
  });
  return out;
}

/** A silent review never sends a message or overwrites an actual reply. */
export async function setReviewed(coach:Who,id:string,reviewed:boolean) {
  if(coach.role!=="coach" || !isUuid(id)) return false;
  return asUser(coach,async c=>!!await one(c,`
    update checkin k set reviewed_at=case when $2 then now() else null end
    from client cl where cl.id=k.client_id and cl.coach_id=$3 and k.id=$1
      and k.status='submitted' and k.coach_reply is null and (k.reviewed_at is null)=$2
    returning k.id`,[id,reviewed,coach.userId]));
}

export type InboxItem={id:string;client:string;name:string;sent:string;due:string;reviewed:boolean;replied:boolean};
export function inboxIndex(coach:Who){
  return asUser(coach,c=>all<InboxItem>(c,`
    select k.id, cl.id client, coalesce(cl.full_name,cl.preferred_name) as name,
      to_char(k.submitted_at at time zone 'Europe/London','YYYY-MM-DD') sent,
      to_char(k.due_on,'YYYY-MM-DD') due,k.reviewed_at is not null or k.coach_reply is not null reviewed,
      k.coach_reply is not null replied
    from checkin k join client cl on cl.id=k.client_id
    where cl.coach_id=$1 and k.status='submitted' order by k.submitted_at desc,k.id`,[coach.userId]));
}

export async function reviewWeek(coach:Who,item:InboxItem){
  return asUser(coach,async c=>{
    const f=await weekFacts(c,item.id);
    if(!f)return null;
    const week=weekNumbers(f);
    const days=Array.from({length:7},(_,i)=>addDays(week.from,i));
    const habits=f.habits.map(h=>{
      const entries=days.map(day=>({
        day,due:(!f.startedOn || day>=f.startedOn) && (!h.days.length || h.days.includes(weekdayOf(day))),
        done:f.habitDone.some(x=>x.key===h.id && x.day===day),
        value:f.habitValues.find(x=>x.key===h.id && x.day===day)?.value
      }));
      return {id:h.id,label:h.label,unit:h.unit,entries,due:entries.filter(e=>e.due).length,done:entries.filter(e=>e.due&&e.done).length};
    });
    const metrics=await all<{day:string;weight:number|null;sleep:number|null;steps:number|null;kcal:number|null;protein:number|null;carbs:number|null;fat:number|null;complete:boolean}>(c,`
      with dates as (select $2::date-i d from generate_series(0,6) i)
      select to_char(d,'YYYY-MM-DD') as "day",coalesce(b.weight_kg::float8,hm.weight) weight,
        coalesce(b.sleep_hours::float8,hm.sleep) sleep,coalesce(b.steps,hm.steps) steps,
        coalesce(n.kcal,4*(n.protein_g+n.carbs_g)+9*n.fat_g)::float8 kcal,
        n.protein_g::float8 protein,n.carbs_g::float8 carbs,n.fat_g::float8 fat,
        exists(select 1 from food_day_done fd where fd.client_id=$1 and fd.day=d) complete
      from dates left join body_metric b on b.client_id=$1 and b.day=d
      left join nutrition_log n on n.client_id=$1 and n.day=d
      ${habitReadings} order by d`,[item.client,week.to]);
    const entries=await all<{day:string;at:string;name:string|null;amount:number|null;unit:string|null;
      kind:string;protein:number|null;carbs:number|null;fat:number|null;kcal:number}>(c,`
      select to_char(day,'YYYY-MM-DD') as "day",to_char(created_at at time zone 'Europe/London','HH24:MI') as "at",
        food_name as name,amount::float8 as amount,amount_unit as unit,kind,protein_g as protein,
        carbs_g as carbs,fat_g as fat,kcal from nutrition_entry
      where client_id=$1 and day between $2 and $3 order by day,created_at,id`,[item.client,week.from,week.to]);
    const food=metrics.map(({day,kcal,protein,carbs,fat,complete})=>({
      day,kcal,protein,carbs,fat,complete,entries:entries.filter(e=>e.day===day)
    }));
    const training=await all<LiftRow>(c,`
      select s.id as session,s.title_snapshot title,to_char(s.started_at at time zone 'Europe/London','YYYY-MM-DD') as "day",
        l.id,l.exercise_id "exerciseId",e.name,l.type::text as "type",l.load_kg::float8 "loadKg",l.reps
      from workout_session s join logged_set l on l.session_id=s.id and l.client_id=s.client_id
      join exercise e on e.id=l.exercise_id
      where s.client_id=$1 and s.status='finished' and l.completed_at is not null
        and s.started_at>=($2::date::timestamp at time zone 'Europe/London')
        and s.started_at<(($3::date+1)::timestamp at time zone 'Europe/London')
      order by s.started_at desc,l.position,l.completed_at`,[item.client,week.from,week.to]);
    const focus=await one<{note:string;measure:string;target:number|null}>(c,"select note,measure,target from review_focus where checkin_id=$1",[item.id]);
    const reply=await one<{text:string|null}>(c,"select coach_reply as text from checkin where id=$1",[item.id]);
    return {week,habits,metrics,food,training,focus,reply:reply?.text,sessions:f.sessionDates.filter(d=>d>=week.from && d<=week.to).length};
  });
}

export function weekRecords(coach:Who,item:InboxItem){
  return asUser(coach,async c=>{
    const sets=await workingSets(c,undefined,{client:item.client,end:item.sent});
    if(!sets.length || sets.length>=MAX_SETS)return [];
    return recordEvents(sets,await refs(coach,c)).filter(x=>x.date>=addDays(item.sent,-6))
      .map(x=>x.name+", "+recordText(x.record));
  });
}

export function saveFocus(coach:Who,id:string,note:string,measure:string,target:number|null){
  if(!isUuid(id)||typeof note!=="string"||note.length>500||!["sessions","food","manual"].includes(measure))return false;
  if(measure!=="manual" && (target==null || !Number.isInteger(target) || target<1 || target>7))return false;
  return asUser(coach,async c=>{
    if(!note.trim()){
      await c.query("delete from review_focus where checkin_id=$1",[id]);
      return true;
    }
    await c.query(`insert into review_focus(checkin_id,note,measure,target) values($1,$2,$3,$4)
      on conflict(checkin_id) do update set note=excluded.note,measure=excluded.measure,target=excluded.target`,
      [id,note.trim(),measure,measure==="manual"?null:target]);
    return true;
  });
}
