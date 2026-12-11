"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { RemindersView } from "./RemindersView";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { addDays, clientAutomations, eventNotification, META, type Automation, type ClientAutomationId, type ClientPrefs } from "@/domain/coaching/automations";
import { forClient } from "@/domain/coaching/broadcasts";
import { detectPlatform } from "@/domain/coaching/onboarding";
import { clientFacts, DEMO_NOW, effective, sentSoFar, useAutomations, useReminderPrefs } from "@/prototype/automations-store";
import { useFromRhys } from "@/prototype/from-rhys-store";
import { useOnboarding } from "@/prototype/onboarding-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { createDemoStore } from "@/prototype/demo-store";
import { useActivity } from "@/prototype/activity-store";

/** When Jamie last opened the list, so the bell can show a dot for anything newer. */
const seenStore = createDemoStore<string>("rdh:demo:reminders-seen:v1", "");
export const REMINDERS_SEEN_KEY = seenStore.key;

/** Everything that's gone to Jamie (newest first). Shared by the bell and the list. */
export function useSent() {
  const [autos, , ready] = useAutomations();
  const [prefs] = useReminderPrefs();
  const [setup] = useCoachSetup();
  const [onb] = useOnboarding();
  const [fr, , frReady] = useFromRhys();
  const live = effective(autos);
  const facts = clientFacts(DEMO_CLIENT_ID, setup, onb, prefs);
  const since = addDays(DEMO_NOW.date, -2);
  const events = forClient(fr, DEMO_CLIENT_ID, setup.clientTier[DEMO_CLIENT_ID]).announcements
    .filter((a) => a.sentAt.slice(0, 10) >= since && a.sentAt.slice(0, 10) <= DEMO_NOW.date)
    .flatMap((a) => {
      const n = eventNotification(live, facts, "from_rhys", a.id);
      return n ? [{ key: n.key, title: n.title, body: `${a.title}. ${n.body}`, at: a.sentAt }] : [];
    });
  return { sent: sentSoFar(live, facts, events), ready: ready && frReady, autos: live, prefs };
}

export function useBellDot() {
  const { sent, ready } = useSent();
  const [seen, , seenReady] = seenStore.useStore();
  return ready && seenReady && !!sent[0] && sent[0].sentAt > seen;
}

const VIA = { push: "Notification", email: "Email", inbox: "In the app" } as const;

export function Reminders() {
  const { sent, ready, autos, prefs } = useSent();
  const [acts] = useActivity();
  const items = [
    ...sent.map((r) => ({ key: r.key, title: r.title, body: r.body, sentAt: `${r.sentAt.slice(0, 16)}:00Z`, via: VIA[r.channel] })),
    ...acts.map((a) => ({ key: a.id, title: a.title, body: a.body, sentAt: a.at, via: "Confirmation" })),
  ].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const [, setPrefs] = useReminderPrefs();
  const [, setSeen] = seenStore.useStore();
  const { emit } = useFeedback();
  const newest = ready ? sent[0]?.sentAt : undefined;
  useEffect(() => { if (newest) setSeen(newest); }, [newest, setSeen]);
  return (
    <ClientShell active="more">
      <RemindersView
        top={<ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/coach/automations", label: "Rhys sets these →" }]} />}
        back={{ href: "/client/more", label: "More" }}
        today={DEMO_NOW.date} items={items} ready={ready} autos={autos} off={prefs.off} quiet={prefs.quiet}
        onToggle={(id, on) => { emit("selection"); setPrefs((p) => ({ ...p, off: on ? p.off.filter((x) => x !== id) : [...p.off, id] })); }}
        onQuiet={(q) => setPrefs((p) => ({ ...p, quiet: q }))}
        phone={<PhoneNotifications prefs={prefs} setPrefs={setPrefs} />}
      />
    </ClientShell>
  );
}

type Perm = "unsupported" | "ios-browser" | NotificationPermission;
const noop = () => () => {};
function readPerm(): Perm {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (detectPlatform(navigator.userAgent) === "ios" && !standalone) return "ios-browser";
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/**
 * Asks the phone for permission, from a tap, and remembers it. In Phase 1 a granted permission
 * also saves a Web Push subscription; in the demo nothing is sent to the phone.
 */
export function PhoneNotifications({ prefs, setPrefs, onOn, demoNote = "Reminders show in the list below." }: { prefs: ClientPrefs; setPrefs: (f: (p: ClientPrefs) => ClientPrefs) => void; onOn?: () => void; demoNote?: string }) {
  const { emit } = useFeedback();
  const initial = useSyncExternalStore(noop, readPerm, () => "default" as Perm);
  const [perm, setPerm] = useState<Perm | null>(null);
  const p = perm ?? initial;
  const ask = async () => {
    const r = await Notification.requestPermission();
    setPerm(r);
    if (r === "granted") { emit("success"); setPrefs((x) => ({ ...x, push: true })); onOn?.(); }
  };
  return (
    <div className="rm-phone">
      {p === "granted" && prefs.push ? (
        <>
          <div className="rm-ol">On for this phone</div>
          <p className="t-s muted">Reminders come as notifications. Without them they come by email or wait here.</p>
          <button className="st-later" onClick={() => setPrefs((x) => ({ ...x, push: false }))}>Turn off on this phone</button>
        </>
      ) : p === "ios-browser" ? (
        <>
          <div className="rm-ol">Put the app on your home screen first</div>
          <p className="t-s muted">iPhones only allow notifications from apps on the home screen. Start here shows you how, then come back and turn these on.</p>
        </>
      ) : p === "unsupported" ? (
        <>
          <div className="rm-ol">This browser can&apos;t show notifications</div>
          <p className="t-s muted">You&apos;ll still get the important ones by email, and they all show here.</p>
        </>
      ) : p === "denied" ? (
        <>
          <div className="rm-ol">Notifications are blocked</div>
          <p className="t-s muted">Turn them on for this app in your phone&apos;s settings, then come back.</p>
        </>
      ) : (
        <>
          <div className="rm-ol">Get them on this phone</div>
          <p className="t-s muted">So you know when your check-in&apos;s due. Nothing at night.</p>
          <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={() => { void ask(); }}>Turn on notifications</Pressable>
        </>
      )}
      <p className="t-xs dim rm-demo">Demo: your phone saves the permission, but nothing gets sent to it until the app is live. {demoNote}</p>
    </div>
  );
}
