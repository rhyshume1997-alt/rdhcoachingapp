"use client";

import { ListRow } from "@/components/client/ui/Ui";
import { useState, useSyncExternalStore } from "react";
import { installAdvice, installContext, openInBrowserHref, type InstallContext, type StepIcon } from "@/domain/coaching/install";
import "./install.css";

/*
 * Putting the app on the home screen. Chrome on Android hands us an install prompt we can show
 * as a real button; it fires once per page load, so it's caught here as soon as this file loads
 * (Today loads it too, so the button is ready when they tap through). iPhones can't be prompted,
 * so they get the taps as pictures. Inside Instagram or Facebook's browser nothing can be added,
 * so they're sent to Safari or Chrome first. Hidden once the app's on the home screen.
 */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: InstallEvent | null = null;
let installedNow = false;
const subs = new Set<() => void>();
const ping = () => subs.forEach((f) => f());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallEvent; ping(); });
  window.addEventListener("appinstalled", () => { deferred = null; installedNow = true; ping(); });
}

function subscribe(f: () => void) {
  subs.add(f);
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener?.("change", f);
  return () => { subs.delete(f); mq.removeEventListener?.("change", f); };
}
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
let ctxCache: InstallContext | null = null;
const ctxNow = () => (ctxCache ??= installContext(navigator.userAgent, navigator.maxTouchPoints > 1));
const noSub = () => () => {};

/** Where the phone is (null until it's running in the browser), and whether the app's already on the home screen. */
export function useInstallState() {
  const ctx = useSyncExternalStore(noSub, ctxNow, () => null);
  const installed = useSyncExternalStore(subscribe, () => installedNow || standalone(), () => false);
  const prompt = useSyncExternalStore(subscribe, () => deferred, () => null);
  return { ctx, installed, prompt };
}

const HIDE_KEY = "rdh.install.later";
const HIDE_DAYS = 30;
/** "Not now" on the install page hides the Today row for 30 days, on this phone only. */
export function hideInstallRow() { try { localStorage.setItem(HIDE_KEY, String(Date.now())); } catch { /* private mode */ } }
function rowHidden() {
  try { const t = Number(localStorage.getItem(HIDE_KEY)); return t > 0 && Date.now() - t < HIDE_DAYS * 864e5; } catch { return false; }
}

/** The steps, a one-tap button where the browser allows it, or "open this in Safari". */
export function InstallApp({ codeBelow = false }: { codeBelow?: boolean }) {
  const { ctx, installed, prompt } = useInstallState();
  const [result, setResult] = useState<"accepted" | "dismissed" | null>(null);
  if (!ctx) return <div className="ia" aria-hidden style={{ minHeight: 48 }} />;
  if (installed || result === "accepted") return <p className="ia-done"><Icon name="tick" /> The app&apos;s on your home screen. Open it from there.</p>;
  const a = installAdvice(ctx);
  if (a.kind === "phone") {
    return <p className="ia-note">Open {window.location.host} on your phone and the steps will be there. It takes about ten seconds.</p>;
  }
  if (a.kind === "open") return <OpenElsewhere ctx={ctx} browser={a.browser} why={a.why} codeBelow={codeBelow} />;
  return (
    <div className="ia">
      {prompt && (
        <button type="button" className="btn btn-accent btn-lg btn-block" onClick={async () => {
          await prompt.prompt();
          const c = await prompt.userChoice?.catch(() => null);
          if (c) setResult(c.outcome);
          deferred = null; ping();
        }}>Install the app</button>
      )}
      <div className="label">{prompt ? "Or do it yourself" : a.where}</div>
      <ol className="ia-steps">
        {a.steps.map((s, i) => (
          <li key={i}><span className="ia-pic" aria-hidden><Icon name={s.icon} /></span><span>{s.text}</span></li>
        ))}
      </ol>
      {a.hint && <p className="ia-note">{a.hint}</p>}
    </div>
  );
}

function OpenElsewhere({ ctx, browser, why, codeBelow, href }: { ctx: InstallContext; browser: string; why: string; codeBelow?: boolean; href?: string }) {
  const [copied, setCopied] = useState(false);
  const page = href ?? window.location.href;
  const open = openInBrowserHref(ctx.platform, page);
  return (
    <div className="ia">
      <p className="ia-warn">{why} Open it in {browser} first.</p>
      {open && <a className="btn btn-accent btn-lg btn-block" href={open} style={{ textDecoration: "none" }}>Open in {browser}</a>}
      <button type="button" className="btn btn-line btn-lg btn-block" onClick={() => {
        void navigator.clipboard?.writeText(page).then(() => setCopied(true)).catch(() => setCopied(false));
      }}>{copied ? "Link copied" : "Copy the link"}</button>
      <p className="ia-note">{open ? `If nothing happens, copy the link, open ${browser} and paste it in the address bar.` : `Copy the link, open ${browser} and paste it in the address bar.`}{codeBelow ? ` ${browser} won't be signed in yet, so get a code below and type it there.` : ""}</p>
    </div>
  );
}

/** On the invite page: only shows inside another app's browser, before they tap Join. */
export function InAppWarning() {
  const { ctx } = useInstallState();
  if (!ctx?.inApp) return null;
  const a = installAdvice(ctx);
  if (a.kind !== "open") return null;
  return <OpenElsewhere ctx={ctx} browser={a.browser} why={a.why} />;
}

/** A row on Today, on a phone, until the app's on the home screen (or "Not now", for 30 days). */
export function InstallRow() {
  const { ctx, installed } = useInstallState();
  const hidden = useSyncExternalStore(noSub, rowHidden, () => true);
  if (!ctx || installed || hidden || ctx.platform === "other") return null;
  return <ListRow href="/app/install" icon={AddIcon} title="Put the app on your home screen" sub={`One tap to open it, full screen${ctx.platform === "ios" ? ", and reminders on iPhone" : ""}`} />;
}

const AddIcon = ({ size = 24 }: { size?: number }) => <span style={{ display: "inline-grid", width: size, height: size, placeItems: "center" }}><Icon name="add" /></span>;

function Icon({ name }: { name: StepIcon }) {
  const p = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "share": return <svg {...p}><path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16" /><path d="M12 3v11" /><path d="M8.5 6.5 12 3l3.5 3.5" /></svg>;
    case "dots": return <svg {...p}><circle cx="5.5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18.5" cy="12" r="1.2" fill="currentColor" /></svg>;
    case "dots-v": return <svg {...p}><circle cx="12" cy="5.5" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="18.5" r="1.2" fill="currentColor" /></svg>;
    case "menu": return <svg {...p}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
    case "add": return <svg {...p}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8.5v7M8.5 12h7" /></svg>;
    case "tick": return <svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
  }
}
