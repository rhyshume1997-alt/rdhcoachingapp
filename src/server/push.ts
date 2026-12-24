import "server-only";
import webpush from "web-push";

/**
 * Web Push with our own VAPID keys: no third-party notification service. The browser's own push
 * service (Apple, Google, Mozilla) carries an encrypted payload it can't read.
 *
 * Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto: or https:). Make the keys
 * once with `npx web-push generate-vapid-keys`. Without them, reminders still land in the app's
 * list (and by email where Rhys allows it), they just don't buzz a phone.
 */

export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";

export interface PushTarget { id: string; endpoint: string; p256dh: string; auth: string }
/** `tag` is opaque: two with the same one share a slot on the lock screen. `renotify` buzzes again when one replaces another. */
export interface PushMessage { title: string; body: string; url: string; tag: string; renotify?: boolean }
export type PushOutcome = "ok" | "gone" | "failed";

type Sender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, opts: webpush.RequestOptions) => Promise<{ statusCode: number }>;

export async function sendPush(t: PushTarget, m: PushMessage, send: Sender = webpush.sendNotification): Promise<PushOutcome> {
  if (!pushConfigured()) return "failed";
  try {
    await send({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify(m), {
      vapidDetails: { subject: process.env.VAPID_SUBJECT!, publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY! },
      TTL: 4 * 3600, // a reminder that's hours late isn't worth showing
      urgency: "normal",
      timeout: 10_000,
    });
    return "ok";
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    return code === 404 || code === 410 ? "gone" : "failed";
  }
}

/** Only push services run by browser makers. Stops a client registering an endpoint that points elsewhere. */
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^push\.services\.mozilla\.com$/, /^android\.googleapis\.com$/];
export function pushSubProblem(s: { endpoint: unknown; keys?: { p256dh?: unknown; auth?: unknown } }): string | null {
  if (typeof s.endpoint !== "string" || s.endpoint.length > 1000) return "Bad subscription.";
  let u: URL;
  try { u = new URL(s.endpoint); } catch { return "Bad subscription."; }
  if (u.protocol !== "https:" || !PUSH_HOSTS.some((h) => h.test(u.hostname))) return "That push service isn't one we know.";
  const b64 = /^[A-Za-z0-9_-]+={0,2}$/;
  if (typeof s.keys?.p256dh !== "string" || !b64.test(s.keys.p256dh) || s.keys.p256dh.length > 200) return "Bad subscription.";
  if (typeof s.keys?.auth !== "string" || !b64.test(s.keys.auth) || s.keys.auth.length > 100) return "Bad subscription.";
  return null;
}
