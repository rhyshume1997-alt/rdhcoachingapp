import { parseDemoUrl } from "../content/demo";

/**
 * Onboarding: the first few minutes in the app, set up by Rhys.
 *
 * Rhys decides the steps (one list for everyone, switch built-in ones off, add your own), and adds a
 * welcome video and note per client. The client sees one step at a time, in plain words, and
 * can always skip and come back. Nothing here is shown to anyone but that client and Rhys.
 */

export type StepKind = "welcome" | "profile" | "install" | "reminders" | "tour" | "practice" | "checkin" | "custom";

export interface OnboardingStep {
  id: string;
  kind: StepKind;
  title: string;
  /** one or two short sentences. Plain words, one thing per step. */
  body: string;
  /** optional Loom, YouTube or Vimeo link from Rhys for this step */
  videoUrl?: string;
  on: boolean;
}

export interface ClientOnboarding {
  /** Rhys's welcome video for this client (Loom, YouTube, Vimeo or an uploaded file) */
  welcomeVideoUrl?: string;
  /** a personal line from Rhys, shown with the video */
  note?: string;
  invite?: { code: string; sentAt: string; expiresAt: string; acceptedAt?: string };
  /** step id -> ISO time it was done */
  done: Record<string, string>;
  skipped?: Record<string, string>;
  finishedAt?: string;
}

export const BUILT_IN: Record<Exclude<StepKind, "custom">, { title: string; body: string; can: string }> = {
  welcome: { title: "Watch this first", body: "A quick hello from Rhys. It's a couple of minutes and it explains how this works.", can: "Plays Rhys's video for this client, or the one on this step" },
  profile: { title: "Tell us your name", body: "What should we call you, and do you lift in kg or lb?", can: "Name and units" },
  install: { title: "Put the app on your phone", body: "So it opens like any other app, straight from your home screen.", can: "Shows the right steps for iPhone or Android" },
  reminders: { title: "Turn on reminders", body: "So you know when your check-in's due. Never more than two a day, and nothing at night.", can: "Asks the phone for permission to send reminders" },
  tour: { title: "Have a look round", body: "A quick tour. We'll point at each bit and say what it does.", can: "Highlights each part of Today and the tabs, one at a time" },
  practice: { title: "Log a practice set", body: "Try it once here. Nothing gets saved, so you can't get it wrong.", can: "A pretend set with the real buttons" },
  checkin: { title: "Your check-in day", body: "Once a week you tell Rhys how it's going. It takes about 6 minutes.", can: "Shows their check-in day from their tier" },
};

export const DEFAULT_STEPS: OnboardingStep[] = (["welcome", "profile", "install", "reminders", "tour", "practice", "checkin"] as const).map((k) => ({
  id: `s_${k}`, kind: k, title: BUILT_IN[k].title, body: BUILT_IN[k].body, on: true,
}));

export const activeSteps = (steps: OnboardingStep[]) => steps.filter((s) => s.on);

export interface OnboardingStatus {
  done: number;
  total: number;
  next: OnboardingStep | null;
  finished: boolean;
  /** what Rhys sees in the client list */
  label: string;
}

export function onboardingStatus(steps: OnboardingStep[], c: ClientOnboarding | undefined): OnboardingStatus {
  const live = activeSteps(steps);
  const doneIds = new Set(Object.keys(c?.done ?? {}));
  const done = live.filter((s) => doneIds.has(s.id)).length;
  const next = live.find((s) => !doneIds.has(s.id) && !c?.skipped?.[s.id]) ?? live.find((s) => !doneIds.has(s.id)) ?? null;
  const finished = !!c?.finishedAt || (live.length > 0 && done === live.length);
  const label = !c?.invite ? "Not invited" : !c.invite.acceptedAt ? "Invited, not joined" : finished ? "All set up" : `${done} of ${live.length} steps`;
  return { done, total: live.length, next, finished, label };
}

/** Problems with a step before Rhys saves it. Plain English. */
export function stepProblems(s: OnboardingStep): string[] {
  const out: string[] = [];
  if (!s.title.trim()) out.push("Give the step a title.");
  if (s.title.length > 40) out.push("Keep the title under 40 characters so it fits on a phone.");
  if (s.body.length > 160) out.push("Keep the words under 160 characters. One thing per step.");
  if (s.videoUrl?.trim()) out.push(...videoProblems(s.videoUrl));
  return out;
}

export function videoProblems(url: string): string[] {
  if (!url.trim()) return [];
  const d = parseDemoUrl(url);
  if (!d) return ["That link doesn't look right. It needs to start with https://."];
  if (d.kind === "link") return ["Use a Loom, YouTube or Vimeo link so it plays in the app."];
  return [];
}

export function videoLabel(url?: string): string | null {
  const d = url ? parseDemoUrl(url) : null;
  if (!d || d.kind === "link") return null;
  return d.kind === "loom" ? "Loom video" : d.kind === "youtube" ? "YouTube video" : d.kind === "vimeo" ? "Vimeo video" : "Video";
}

/**
 * Invite codes. In the prototype the code is the whole link. In Phase 1 the link carries 32 random
 * bytes; only a SHA-256 of it is stored (`client_invite.token_hash`), it works once, and it runs out
 * after 7 days.
 */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
export function makeInviteCode(random: (n: number) => Uint8Array): string {
  const bytes = random(12);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export const INVITE_DAYS = 7;

export function inviteState(c: ClientOnboarding | undefined, nowIso: string): "none" | "live" | "expired" | "used" {
  if (!c?.invite) return "none";
  if (c.invite.acceptedAt) return "used";
  return Date.parse(c.invite.expiresAt) < Date.parse(nowIso) ? "expired" : "live";
}

/** What the client gets told about installing, by phone. Plain words, numbered. */
export type Platform = "ios" | "android" | "other";
export function detectPlatform(ua: string): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

export const INSTALL_STEPS: Record<Platform, string[]> = {
  ios: ["Tap the Share button at the bottom. It's the square with an arrow pointing up.", "Scroll down and tap Add to Home Screen.", "Tap Add. The app's on your home screen now."],
  android: ["Tap the three dots in the top corner.", "Tap Install app (or Add to Home screen).", "Tap Install. The app's on your home screen now."],
  other: ["Open this page on your phone.", "Follow the steps there. It takes about ten seconds."],
};
