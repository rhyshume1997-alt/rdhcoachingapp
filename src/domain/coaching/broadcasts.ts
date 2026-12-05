/**
 * What Rhys sends out: announcements, files (PDFs) and wins.
 *
 * - Everything has an audience: everyone, one or more tiers, or chosen clients. Who gets what is
 *   worked out on the server (and again in RLS) in Phase 1; here it's the same rules, tested.
 * - Files are PDFs only, checked by their first bytes (not the name), and capped in size.
 * - Wins are short personal messages from Rhys about something the client did. The app suggests
 *   them from the client's own data; Rhys edits and sends, or skips. Nothing is sent on its own.
 */

export type Audience =
  | { kind: "all" }
  | { kind: "tiers"; tierIds: string[] }
  | { kind: "clients"; clientIds: string[] };

export interface Announcement {
  id: string;
  title: string;
  body: string;
  sentAt: string;
  audience: Audience;
  /** a file sent with it */
  fileId?: string;
  /** stays at the top of their Today screen until they've read it */
  pinned: boolean;
}

export interface CoachFile {
  id: string;
  title: string;
  note?: string;
  fileName: string;
  sizeBytes: number;
  addedAt: string;
  audience: Audience;
}

export type WinKind = "pr" | "consistency" | "milestone" | "strength";

export interface Win {
  id: string;
  clientId: string;
  kind: WinKind;
  text: string;
  sentAt: string;
}

export interface FromRhys {
  announcements: Announcement[];
  files: CoachFile[];
  wins: Win[];
  /** suggestion keys Rhys has dealt with (sent or skipped), so they don't come back */
  handled: string[];
}

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const TITLE_MAX = 80;
export const BODY_MAX = 2000;

/** Does this client get it? `tierOf` is the client's current tier. */
export function reaches(a: Audience, clientId: string, tierOf: string | undefined): boolean {
  if (a.kind === "all") return true;
  if (a.kind === "tiers") return !!tierOf && a.tierIds.includes(tierOf);
  return a.clientIds.includes(clientId);
}

export function audienceSize(a: Audience, clientTier: Record<string, string>): number {
  const ids = Object.keys(clientTier);
  return ids.filter((id) => reaches(a, id, clientTier[id])).length;
}

export function audienceLabel(a: Audience, tierName: (id: string) => string, clientName: (id: string) => string): string {
  if (a.kind === "all") return "Everyone";
  const names = a.kind === "tiers" ? a.tierIds.map(tierName) : a.clientIds.map(clientName);
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export function announcementProblems(a: Pick<Announcement, "title" | "body" | "audience">, clientTier: Record<string, string>): string[] {
  const out: string[] = [];
  if (!a.title.trim()) out.push("Give it a title.");
  if (a.title.length > TITLE_MAX) out.push(`Keep the title under ${TITLE_MAX} characters.`);
  if (!a.body.trim()) out.push("Write the message.");
  if (a.body.length > BODY_MAX) out.push(`Keep the message under ${BODY_MAX} characters.`);
  if (audienceSize(a.audience, clientTier) === 0) out.push("Nobody's in that audience. Pick a tier or some clients.");
  return out;
}

/** PDFs start with "%PDF-". The name and the browser's type can say anything. */
export function looksLikePdf(head: Uint8Array): boolean {
  return head.length >= 5 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d;
}

export function fileProblems(f: { head: Uint8Array; sizeBytes: number; title: string }): string[] {
  const out: string[] = [];
  if (!looksLikePdf(f.head)) out.push("That isn't a PDF. Export it as a PDF and try again.");
  if (f.sizeBytes > MAX_PDF_BYTES) out.push("That's over 20MB. Compress it or split it up.");
  if (f.sizeBytes === 0) out.push("That file's empty.");
  if (!f.title.trim()) out.push("Give it a name clients will recognise.");
  return out;
}

const newest = <T extends { sentAt?: string; addedAt?: string }>(a: T, b: T) =>
  (b.sentAt ?? b.addedAt ?? "").localeCompare(a.sentAt ?? a.addedAt ?? "");

/** What one client sees, newest first, pinned announcements on top. */
export function forClient(f: FromRhys, clientId: string, tierOf: string | undefined) {
  const announcements = f.announcements.filter((a) => reaches(a.audience, clientId, tierOf)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || newest(a, b));
  const files = f.files.filter((x) => reaches(x.audience, clientId, tierOf)).sort(newest);
  // a file sent with an announcement reaches whoever got the announcement
  for (const a of announcements) {
    const file = a.fileId && f.files.find((x) => x.id === a.fileId);
    if (file && !files.includes(file)) files.push(file);
  }
  const wins = f.wins.filter((w) => w.clientId === clientId).sort(newest);
  return { announcements, files, wins };
}

/** The one to show on Today: the newest unread pinned announcement, else the newest unread one. */
export function todayCard(list: Announcement[], read: Set<string>): Announcement | null {
  const unread = list.filter((a) => !read.has(a.id));
  return unread.find((a) => a.pinned) ?? unread[0] ?? null;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/* ---------------- wins: suggestions from the client's own data ---------------- */

export interface ClientFacts {
  clientId: string;
  firstName: string;
  /** PRs logged since Rhys last looked */
  newPrs: { exercise: string; detail: string; date: string }[];
  /** consecutive weeks on plan (rest days count as on plan) */
  weeksOnPlan: number;
  sessionsCompleted: number;
  /** main lifts: their best set when they started vs now, as the sets they actually did ("105kg × 8") */
  strength: { exercise: string; then: string; now: string; changePct: number }[];
}

export interface WinSuggestion {
  key: string;
  clientId: string;
  kind: WinKind;
  why: string;
  text: string;
}

const SESSION_MILESTONES = [25, 50, 100, 150, 200, 300, 400, 500];
const WEEK_MILESTONES = [4, 8, 12, 26, 52];

/**
 * Things worth a message. Only what they did, never how much extra they did: no wins for more
 * sessions than planned, more volume or a lower bodyweight. One suggestion per kind per client.
 */
export function suggestWins(c: ClientFacts): WinSuggestion[] {
  const out: WinSuggestion[] = [];
  const pr = c.newPrs[0];
  if (pr) {
    out.push({
      key: `${c.clientId}:pr:${pr.exercise}:${pr.date}`, clientId: c.clientId, kind: "pr",
      why: `PR on ${pr.exercise}: ${pr.detail}`,
      text: `${pr.exercise}, ${pr.detail}. That's a PR. Proper work ${c.firstName}.`,
    });
  }
  const sm = [...SESSION_MILESTONES].reverse().find((m) => c.sessionsCompleted >= m && c.sessionsCompleted - m < 3);
  if (sm) {
    out.push({
      key: `${c.clientId}:sessions:${sm}`, clientId: c.clientId, kind: "milestone",
      why: `${sm} sessions done`,
      text: `${sm} sessions with me. Most people never get to ${sm} of anything. Keep turning up.`,
    });
  }
  const wm = [...WEEK_MILESTONES].reverse().find((m) => c.weeksOnPlan === m);
  if (wm) {
    out.push({
      key: `${c.clientId}:weeks:${wm}`, clientId: c.clientId, kind: "consistency",
      why: `${wm} weeks on plan in a row`,
      text: `${wm} weeks on plan, no gaps. This is the bit that actually changes things.`,
    });
  }
  // quote the real sets, the same ones the client sees on their Progress page
  const best = [...c.strength].sort((a, b) => b.changePct - a.changePct)[0];
  if (best && best.changePct >= 10) {
    out.push({
      key: `${c.clientId}:strength:${best.exercise}:${best.now}`, clientId: c.clientId, kind: "strength",
      why: `${best.exercise}: ${best.then} then, ${best.now} now`,
      text: `Had a look back. Your ${best.exercise} has gone from ${best.then} to ${best.now} since you started. Don't let a flat week make you forget that.`,
    });
  }
  return out;
}
