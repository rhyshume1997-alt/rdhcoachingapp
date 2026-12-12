/**
 * The first-login walkthrough: a look round the app, one thing at a time, that starts by itself on
 * someone's first couple of logins and can be replayed any time.
 *
 * The rule, exactly:
 * - A "visit" is one sign-in on one London day (a hash of the sign-in plus the date). Reloading,
 *   or coming back to Today later the same day on the same sign-in, is the same visit.
 * - It starts by itself on Today when they haven't finished or skipped it, and either this visit is
 *   one it has already started on (they reloaded before closing it), or it has started on fewer
 *   than 2 visits so far.
 * - Done or Skip ends it for good. After 2 visits it stops whatever happened.
 * - For clients, Rhys can switch it off (the 'tour' onboarding step). Replay is always there.
 */

export const MAX_SHOWS = 2;

export interface WalkState {
  shows: number;
  lastVisit: string | null;
  ended: "done" | "skipped" | null;
}

/** one sign-in on one day: the first 16 hex of a hash of the sign-in, and the London date */
export const visitKey = (loginHash: string, day: string) => `${loginHash.slice(0, 16)}:${day}`;

/** Should it start by itself on this visit? */
export function startsByItself(state: WalkState | null, visit: string, off = false): boolean {
  if (off) return false;
  if (!state) return true;
  if (state.ended) return false;
  if (state.lastVisit === visit) return true;
  return state.shows < MAX_SHOWS;
}

/** What a start on this visit leaves behind (the server does the same in one SQL statement). */
export function afterStart(state: WalkState | null, visit: string): WalkState {
  const s = state ?? { shows: 0, lastVisit: null, ended: null };
  if (s.ended || (s.lastVisit !== visit && s.shows >= MAX_SHOWS)) return s;
  return { ...s, shows: s.lastVisit === visit ? s.shows : s.shows + 1, lastVisit: visit };
}

export interface WalkStep { target: string; title: string; body: string }

/**
 * The client's walkthrough on Today. `target` is a data-tour value; a step whose element isn't on
 * screen (no habits, no daily questions) is left out. The tabs are the bottom bar on a phone and
 * the side nav on a laptop: the same elements, so either works.
 */
export const CLIENT_WALK: WalkStep[] = [
  { target: "today", title: "Today's session", body: "What Rhys has planned for today. On a training day, tap Start workout and log each set as you go." },
  { target: "habits", title: "Daily habits", body: "Small jobs Rhys has picked for you. Tap one when it's done. Tap it again to undo." },
  { target: "daily", title: "Rhys's questions", body: "A few quick questions from Rhys each day. Answer what you can." },
  { target: "tab-food", title: "Food", body: "What to eat today, and what's left." },
  { target: "tab-progress", title: "Progress", body: "Your lifts over time, and your best sets." },
  { target: "tab-more", title: "More", body: "Your weekly check-in, bookings, Rhys's files and your account live here." },
];

/**
 * Rhys's walkthrough on his Today. On a laptop the rail has Set up; on a phone Set up is under
 * More, so the More step shows there instead (only the one that's on screen is used).
 */
export const RHYS_WALK: WalkStep[] = [
  { target: "rhys-today", title: "Today", body: "Who needs you today: check-ins, goals to agree and anyone gone quiet. Start here." },
  { target: "rhys-clients", title: "Clients", body: "Everyone you coach. Tap a name for their programme, food and check-ins." },
  { target: "rhys-checkins", title: "Check-ins", body: "Weekly check-ins waiting for your reply." },
  { target: "rhys-bookings", title: "Bookings", body: "Your diary: sessions people have booked, and your hours." },
  { target: "rhys-setup", title: "Set up", body: "Your questions, habits, programmes and reminders. Set them once, change them any time." },
  { target: "rhys-more", title: "More", body: "Set up's in here, with goals, numbers and settings. Set up has your questions, habits, programmes and reminders." },
];
