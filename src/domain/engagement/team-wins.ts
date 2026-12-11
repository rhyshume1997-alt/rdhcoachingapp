import { addDays, daysBetween, fmtDay, winProblem, type WinKind, type WinSnapshot } from "./proof";

/**
 * Team wins and Lifting Lab.
 *
 * Team wins is a short list in the client app of what other clients have hit, with no names. Rules:
 *  - Only there because the owner added it, or said yes to Rhys using it and Rhys posted it.
 *  - No names and no author: the server never sends who to anyone else (team_feed() in Postgres).
 *  - No loads unless the owner chose to show them: with ~30 clients a number can point at someone.
 *  - Lifts and weeks on plan only. Never bodyweight, photos, food, volume, session counts or
 *    comparisons. No reactions, leaderboards, "most" anything or streak comparisons.
 *  - The last 14 days, 20 at most, newest first.
 *
 * Lifting Lab is Rhys's WhatsApp community. Sharing to it is always the person's own tap.
 */

export const TEAM_WINDOW_DAYS = 14;
export const TEAM_MAX = 20;

/** One row of the list, as another client gets it. There's no field for who, by design. */
export interface TeamFeedRow {
  id: string;
  kind: WinKind;
  /** the lift (or, with numbers shown, the goal); null for a goal without numbers */
  title: string | null;
  /** only when the owner chose to show numbers (weeks on plan always say how many weeks) */
  numbers: string | null;
  from: string | null;
  wonOn: string;
  mine: boolean;
}

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "today", "yesterday", "on Tuesday", or "on 3 Dec" */
export function whenSaid(date: string, today: string): string {
  const d = daysBetween(date, today);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `on ${WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]}`;
  return `on ${fmtDay(date)}`;
}

const an = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");

/** The words for one item: a line with no numbers, and the numbers on their own when shown. */
export function teamWinLine(r: Pick<TeamFeedRow, "kind" | "title" | "numbers" | "from" | "wonOn">, today: string): { line: string; numbers: string | null } {
  const when = whenSaid(r.wonOn, today);
  const lift = (r.title ?? "").trim().toLowerCase();
  switch (r.kind) {
    case "pr":
      return { line: `A client hit ${an(lift)} ${lift} PB ${when}`, numbers: r.numbers };
    case "lift":
      return { line: `A client's ${lift} is up since they started`, numbers: r.numbers ? (r.from ? `${r.from} → ${r.numbers}` : r.numbers) : null };
    case "goal":
      return { line: `A client hit their goal ${when}`, numbers: r.numbers && r.title ? `${r.title}: ${r.numbers}` : null };
    case "weeks":
      return { line: r.numbers ? `A client's done ${r.numbers} on plan` : "A client's been on plan for weeks", numbers: null };
  }
}

/** Can this win go in Team wins? Real logged lifts or weeks on plan, from the last two weeks. */
export function teamWinProblem(w: Pick<WinSnapshot, "kind" | "title" | "big" | "detail" | "text" | "date"> & { from?: string }, today: string): string | null {
  const p = winProblem(w);
  if (p) return p;
  if (/session|check-?in/i.test([w.title, w.big, w.detail, w.text].join(" "))) return "Only the lift and the set go in.";
  if (w.date > today || daysBetween(w.date, today) >= TEAM_WINDOW_DAYS) return "Team wins only shows the last two weeks.";
  return null;
}

export const inTeamWindow = (date: string, today: string) => date <= today && date >= addDays(today, -(TEAM_WINDOW_DAYS - 1));

/** The client's own words for Lifting Lab: the lift and the set, nothing else. */
export function liftingLabCaption(w: WinSnapshot): string {
  switch (w.kind) {
    case "pr": return `New PB on ${w.title.toLowerCase()}: ${w.big}. ${w.detail}`;
    case "lift": return `${w.title}: ${w.from} when I started, ${w.big} now.`;
    case "goal": return `Goal done: ${w.title}. ${w.big}.`;
    case "weeks": return `${w.big} on plan in a row.`;
  }
}

/**
 * The WhatsApp fallback when the phone can't share a picture. wa.me can't open a group directly,
 * so this opens WhatsApp with the words ready and the person picks Lifting Lab themselves.
 */
export const waShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** Rhys's Lifting Lab invite link: a WhatsApp group invite and nothing else. */
export function liftingLabLinkProblem(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return "Paste the group's invite link.";
  if (!/^https:\/\//i.test(s)) return "It needs to start with https://";
  if (!/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(s)) return "Use the group's invite link. It starts with https://chat.whatsapp.com/";
  return null;
}
