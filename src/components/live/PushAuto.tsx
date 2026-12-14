"use client";

import { useEffect, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { keepPushOn, pushState, turnOnPush, type PushState } from "./push-client";

const LATER_KEY = "rdh:push-later";
const LATER_DAYS = 7;

/**
 * Notifications on Today. A phone only lets an app ask once the person taps, so this is the tap:
 * one button, asked on Today until it's on. Once it's allowed it stays on by itself (keepPushOn
 * runs on every visit). "Not now" hides it for a week. Blocked, or an iPhone still in Safari: it
 * says nothing here (Reminders explains, and Today already shows how to add it to the home screen).
 */
export function PushAuto({ vapidKey, who }: { vapidKey: string; who: "client" | "rhys" }) {
  const { emit } = useFeedback();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [later, setLater] = useState(true);
  useEffect(() => {
    if (!vapidKey) return;
    const until = Number(localStorage.getItem(LATER_KEY) ?? 0);
    setLater(Date.now() < until);
    void pushState().then(async (s) => {
      // allowed before but not subscribed here (a new install, or the phone dropped it): back on, no tap
      if (s === "off" && "Notification" in window && Notification.permission === "granted") {
        if (await keepPushOn(vapidKey).catch(() => false)) s = "on";
      } else if (s === "on") {
        void keepPushOn(vapidKey).catch(() => false); // tell the server again, in case it lost it
      }
      setState(s);
    });
  }, [vapidKey]);
  if (!vapidKey || state !== "off" || later) return null;
  const why = who === "rhys"
    ? "So you hear when someone finishes a workout, books or answers you, and get your morning list."
    : "So you know when your check-in's due and when Rhys replies. Nothing at night.";
  return (
    <section className="push-ask" aria-label="Notifications">
      <div>
        <b>Turn on notifications</b>
        <p>{why}</p>
        {err && <p className="push-err" role="alert">{err}</p>}
      </div>
      <div className="push-acts">
        <button className="btn btn-accent" disabled={busy} onClick={() => {
          emit("selection");
          setBusy(true); setErr(null);
          // straight from the tap: iPhones only ask inside one
          void turnOnPush(vapidKey).then((r) => {
            setState(r.state);
            if (!r.ok && r.error) setErr(r.error);
          }).catch(() => setErr("Couldn't turn them on. Try again.")).finally(() => setBusy(false));
        }}>{busy ? "Turning on…" : "Turn on"}</button>
        <button className="push-later" onClick={() => { localStorage.setItem(LATER_KEY, String(Date.now() + LATER_DAYS * 86_400_000)); setLater(true); }}>Not now</button>
      </div>
    </section>
  );
}
