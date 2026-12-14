"use client";

import { removePushAction, savePushAction } from "@/server/actions/push";

/** Web Push on this phone: register the service worker, subscribe with our VAPID key, tell the server. */

export type PushState = "unsupported" | "ios-browser" | "denied" | "off" | "on";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  if (isIos() && !standalone()) return "ios-browser";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Call from a tap: iOS only asks inside a user gesture. */
export async function turnOnPush(vapidKey: string): Promise<{ ok: boolean; error?: string; state: PushState }> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return { ok: false, state: perm === "denied" ? "denied" : "off" };
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) }));
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const r = await savePushAction({ endpoint: j.endpoint, keys: j.keys });
  if (!r.ok) { await sub.unsubscribe().catch(() => {}); return { ok: false, error: r.error, state: "off" }; }
  return { ok: true, state: "on" };
}

export async function turnOffPush(): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await removePushAction(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/**
 * Once someone's said yes on this phone, keep it on without asking again: subscribe if the phone
 * lost its subscription and tell the server again (it upserts by endpoint). Needs no tap, because
 * the phone only lets this run once permission's already granted.
 */
export async function keepPushOn(vapidKey: string): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) }));
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  return (await savePushAction({ endpoint: j.endpoint, keys: j.keys })).ok;
}
