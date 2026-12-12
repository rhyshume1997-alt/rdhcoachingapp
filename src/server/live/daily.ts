import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { answerableDays, canAnswerFor, cleanDaily, dailySeries, type DailyAnswers, type DailyRow, type DailySeries } from "@/domain/coaching/daily-questions";
import type { DailyQuestions } from "@/domain/coaching/plans";
import type { ClientWho } from "./client";

/**
 * Daily questions, live. A client reads the list that's published for their own tier and writes
 * their own answers for today or yesterday; Rhys reads his own clients' answers. RLS and the
 * daily_answer guard in Postgres check the same things again.
 *
 * Nothing in here feeds points, consistency, the at-risk radar, patterns or reminders.
 */

export interface MyDaily {
  versionId: string;
  questions: DailyQuestions["questions"];
  today: string;
  yesterday: string;
  answers: { today: DailyAnswers; yesterday: DailyAnswers };
}

/** The client's daily questions and what they've answered today and yesterday. Null when their tier has none live. */
export async function myDaily(who: ClientWho): Promise<MyDaily | null> {
  const [today, yesterday] = answerableDays(londonDate());
  return asUser(who, async (c) => {
    const v = await one<{ id: string; body: DailyQuestions }>(c, "select v.id, v.body from daily_question_version v where v.status = 'published' and on_tier(v.tier_id)");
    if (!v || v.body.questions.length === 0) return null;
    const rows = await all<{ day: string; answers: DailyAnswers }>(c,
      "select to_char(day, 'YYYY-MM-DD') \"day\", answers from daily_answer where client_id = $1 and day in ($2, $3)", [who.clientId, today, yesterday]);
    // answers given against an older version still show where the question's the same
    const pick = (d: string) => cleanDaily(v.body, rows.find((r) => r.day === d)?.answers ?? {});
    return { versionId: v.id, questions: v.body.questions, today, yesterday, answers: { today: pick(today), yesterday: pick(yesterday) } };
  });
}

/**
 * Saves the client's answers for a day as they stand (the whole set, so a retry is harmless). Only
 * answers to questions on the live version are kept; clearing them all removes the day.
 */
export async function saveDaily(who: ClientWho, day: string, answers: unknown): Promise<{ ok: true; saved: number } | { ok: false; error: string }> {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !canAnswerFor(londonDate(), day)) return { ok: false, error: "You can only answer for today or yesterday." };
  return asUser(who, async (c) => {
    const v = await one<{ id: string; body: DailyQuestions }>(c, "select v.id, v.body from daily_question_version v where v.status = 'published' and on_tier(v.tier_id)");
    if (!v || v.body.questions.length === 0) return { ok: false, error: "Rhys has taken the daily questions off for now." };
    const clean = cleanDaily(v.body, answers);
    if (Object.keys(clean).length === 0) {
      await c.query("delete from daily_answer where client_id = $1 and day = $2", [who.clientId, day]);
      return { ok: true, saved: 0 };
    }
    await c.query(`insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, $4)
      on conflict (client_id, day) do update set version_id = excluded.version_id, answers = excluded.answers`,
      [who.clientId, day, v.id, JSON.stringify(clean)]);
    return { ok: true, saved: Object.keys(clean).length };
  });
}

/** Rhys's view: the last `days` days of a client's answers, one series per question. Empty when there are none. */
export async function clientDaily(coach: Who, clientId: string, days = 14): Promise<{ today: string; series: DailySeries[] }> {
  const today = londonDate();
  if (coach.role !== "coach" || !isUuid(clientId)) return { today, series: [] };
  return asUser(coach, async (c) => {
    const rows = await all<DailyRow>(c, `
      select to_char(a.day, 'YYYY-MM-DD') "day", a.answers, v.body->'questions' questions
        from daily_answer a join daily_question_version v on v.id = a.version_id
       where a.client_id = $1 and a.day > $2::date - $3::int and a.day <= $2::date order by a.day`, [clientId, today, days]);
    return { today, series: dailySeries(rows, today, days) };
  });
}
