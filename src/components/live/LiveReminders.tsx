"use client";

import { useEffect, useRef, useState } from "react";
import { RemindersView } from "@/components/client/RemindersView";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import type { ClientAutomationId } from "@/domain/coaching/automations";
import type { MyReminders } from "@/server/live/reminders";
import { markRemindersReadAction, saveReminderPrefsAction } from "@/server/actions/client";
import { pushState, turnOffPush, turnOnPush, type PushState } from "./push-client";

const VIA = { push: "Notification", email: "Email", inbox: "In the app" } as const;

export function LiveReminders({ data, today }: { data: MyReminders; today: string }) {
  const { emit } = useFeedback();
  const [off, setOff] = useState<ClientAutomationId[]>(data.prefs.off);
  const [quiet, setQuiet] = useState(data.prefs.quiet);
  const [days, setDays] = useState<number[]>(data.prefs.trainingDays);
  const toast = useToast();
  const [failed, setFailed] = useState(false);
  const first = useRef(true);
  useEffect(() => { void markRemindersReadAction(); }, []);
  // Every tap saves straight away. Saves run one after another and only the newest state is sent
  // once the one in flight is back, so the last word always wins; "Saved" only shows when the
  // latest state is on the server, and "Saving…" shows until then.
  const ver = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const v = ++ver.current;
    const prefs = { off, quiet, trainingDays: days };
    setSaving(true);
    chain.current = chain.current.then(async () => {
      if (v !== ver.current) return; // a newer state is queued: save that instead
      const r = await saveReminderPrefsAction(prefs).catch(() => ({ ok: false }));
      if (v !== ver.current) return;
      setSaving(false);
      setFailed(!r.ok);
      if (r.ok) toast({ title: "Saved", body: "Your reminders are set." });
    });
  }, [off, quiet, days, toast]);
  // closing the page mid-save asks first, so a day tapped last isn't lost
  useEffect(() => {
    if (!saving) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [saving]);
  const items = data.sent.map((r) => ({ key: r.id, title: r.title, body: r.body, sentAt: r.at, via: VIA[r.channel], replyHref: r.auto ? data.replyHref : null }));
  return (
    <RemindersView
      today={today} items={items} ready autos={data.autos} off={off} quiet={quiet} listNote="Last 2 weeks"
      onToggle={(id, on) => { emit("selection"); setOff((xs) => (on ? xs.filter((x) => x !== id) : [...xs, id])); }}
      onQuiet={(q) => { emit("selection"); setQuiet(q); }}
      trainingDays={days} onTrainingDays={(d) => { emit("selection"); setDays(d); }}
      back={{ href: "/app/more", label: "More" }}
      status={saving ? <p className="t-xs muted" role="status" style={{ margin: 0 }}>Saving…</p>
        : failed ? <p className="lv-err" role="alert">That didn&apos;t save. Check your signal and change it again.</p> : null}
      phone={<PhonePush ready={data.pushReady} vapidKey={data.vapidKey} />}
    />
  );
}

/** Turn notifications on or off for this phone. Also used on Rhys's side. */
export function PhonePush({ ready, vapidKey, who = "client" }: { ready: boolean; vapidKey: string; who?: "client" | "rhys" }) {
  const { emit } = useFeedback();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void pushState().then(setState); }, []);
  if (!ready) {
    return (
      <div className="rm-phone">
        <div className="rm-ol">Notifications aren&apos;t switched on yet</div>
        <p className="t-s muted">{who === "rhys" ? "Add the VAPID keys to the server's .env (see the homelab README) and they'll work." : "Rhys is still setting them up. Reminders show in the list below until then."}</p>
      </div>
    );
  }
  return (
    <div className="rm-phone">
      {state === null ? <div style={{ minHeight: 60 }} /> : state === "on" ? (
        <>
          <div className="rm-ol">On for this phone</div>
          <p className="t-s muted">{who === "rhys" ? "Your morning list, and what clients do as it happens. Pick which ones buzz in Reminders." : "Reminders come as notifications. They show in the list below too."}</p>
          <button className="st-later" disabled={busy} onClick={async () => { setBusy(true); try { await turnOffPush(); setState("off"); } catch { setErr("Couldn't turn them off. Try again."); } finally { setBusy(false); } }}>Turn off on this phone</button>
        </>
      ) : state === "ios-browser" ? (
        <>
          <div className="rm-ol">Put the app on your home screen first</div>
          <p className="t-s muted">iPhones only allow notifications from apps on the home screen. In Safari: Share, then Add to Home Screen. Open it from there and come back here.</p>
        </>
      ) : state === "unsupported" ? (
        <>
          <div className="rm-ol">This browser can&apos;t show notifications</div>
          <p className="t-s muted">They&apos;ll all show here instead{who === "client" ? ", and the important ones by email if Rhys has that on" : ""}.</p>
        </>
      ) : state === "denied" ? (
        <>
          <div className="rm-ol">Notifications are blocked</div>
          <p className="t-s muted">Turn them on for this app in your phone&apos;s settings, then come back.</p>
        </>
      ) : (
        <>
          <div className="rm-ol">Get them on this phone</div>
          <p className="t-s muted">{who === "rhys" ? "Your morning list, plus what clients do as it happens." : "So you know when your check-in's due. Nothing at night."}</p>
          <Pressable className="btn btn-accent btn-lg" feedback={null} disabled={busy} onClick={() => {
            setBusy(true); setErr(null);
            void turnOnPush(vapidKey).then((r) => { setState(r.state); if (r.ok) emit("success"); else if (r.error) setErr(r.error); }).catch(() => setErr("Couldn't turn them on. Try again.")).finally(() => setBusy(false));
          }}>Turn on notifications</Pressable>
        </>
      )}
      {err && <p className="lv-err" role="alert">{err}</p>}
    </div>
  );
}
