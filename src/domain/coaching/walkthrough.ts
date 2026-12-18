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
  { target: "today", title: "Today's session", body: "Your plan for today is here. Tap each highlight to practise. Nothing gets logged during the tour." },
  { target: "start", title: "Start your workout", body: "Tap the bar or slide the handle to the right. After each set, check the weight and reps, then tap Log set." },
  { target: "tab-train", title: "Train", body: "You can also find your workouts here. If you leave mid-session, you can pick up where you left off." },
  { target: "habits", title: "Daily habits", body: "Come back to Today for your habits. Tick what you’ve done or enter a number, like your steps." },
  { target: "save-habits", title: "Save your habits", body: "Tap Save to keep your progress. When you’re finished, choose Complete for the day." },
  { target: "daily", title: "Daily questions", body: "These answers go to Rhys and save as you go. Skip anything that doesn’t apply." },
  { target: "check-in", title: "Weekly check-in", body: "Open your check-in here to see what’s due and tell Rhys how the week went." },
  { target: "journey", title: "The Journey", body: "Swipe through your phases. Open Wrapped to look back at your weeks, months and anniversaries." },
  { target: "tab-food", title: "Food", body: "Find your meal plan and see what’s left for today." },
  { target: "tab-progress", title: "Progress", body: "See how your lifts have changed and look back at your best sets." },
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
