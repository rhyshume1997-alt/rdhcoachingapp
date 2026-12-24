"use client";

import { useState } from "react";
import { CoachAutomationsView, type AutoTab } from "@/components/coach/CoachAutomationsView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { automationProblems, type Automation, type AutomationId } from "@/domain/coaching/automations";
import type { LiveClientFacts } from "@/server/live/reminders";
import { saveAutomationsAction } from "@/server/actions/coach";
import type { AutoRule } from "@/domain/coaching/auto-messages";
import { AutoMessages } from "./AutoMessages";
import { PhonePush } from "./LiveReminders";
import { SETUP } from "./PageHead";
import { BACK_TO_SETUP } from "./setup-pages";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Rhys's reminders, live. Edits stay on this page until Save; the tick reads what's saved. */
export function LiveAutomations({ autos: saved, clients, today, pushReady, emailReady, vapidKey, rules, whatsappOn }: { autos: Automation[]; clients: LiveClientFacts[]; today: string; pushReady: boolean; emailReady: boolean; vapidKey: string; rules: AutoRule[]; whatsappOn: boolean }) {
  const { emit } = useFeedback();
  const [autos, setAutos] = useState(saved);
  const [base, setBase] = useState(saved);
  const [tab, setTab] = useState<AutoTab>("clients");
  const [clientId, setClientId] = useState(clients.find((c) => c.facts.joined)?.facts.id ?? clients[0]?.facts.id ?? "");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const dirty = JSON.stringify(autos) !== JSON.stringify(base);
  const held = autos.filter((a) => a.on && automationProblems(a).length > 0).length;
  const picked = clients.find((c) => c.facts.id === clientId);
  const patch = (id: AutomationId, p: Partial<Automation>) => setAutos((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const save = async () => {
    setBusy(true); setErr(null);
    const r = await saveAutomationsAction(autos).catch(() => ({ ok: false as const, error: "That didn't go. Check your signal and try again." })).finally(() => setBusy(false));
    if (!r.ok) { emit("warning"); setErr(r.error); return; }
    emit("success"); setBase(autos); flash("Saved. The next reminders go out with these.");
  };
  return (
    <CoachAutomationsView
      tab={tab} onTab={setTab} autos={autos} patch={patch} hydrated today={today}
      clients={clients.map((c) => ({ id: c.facts.id, name: c.coach.name }))} clientId={clientId} onPick={setClientId}
      facts={picked?.facts ?? null}
      factsNote={picked && picked.facts.joined ? (
        <p className="t-xs dim" style={{ marginTop: 8 }}>
          {picked.facts.prefs.push ? "Notifications on." : "Notifications not on yet."}{" "}
          {picked.trainingDays.length ? `Trains ${picked.trainingDays.map((d) => DAY[d - 1]).join(", ")}` : "Hasn't picked training days, so no training reminders"}
          {picked.planned ? `, ${picked.planned} a week planned.` : "."}
        </p>
      ) : null}
      coachFacts={clients.map((c) => c.coach)}
      clientHref={(id) => `/rhys/clients/${id}`}
      eyebrow={SETUP} title="Reminders" back={BACK_TO_SETUP}
      headerAction={
        tab === "messages" && !dirty ? null : <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
          {dirty || busy
            ? <button className="btn btn-accent" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
            : <span className="t-s dim" role="status" style={{ minHeight: 48, display: "inline-flex", alignItems: "center" }}>Saved</span>}
          {dirty && <button className="btn btn-ghost t-xs" disabled={busy} onClick={() => setAutos(base)}>Undo changes</button>}
        </div>
      }
      notice={
        <>
          {(!pushReady || !emailReady) && (
            <p className="lv-banner" role="note">
              {!pushReady && !emailReady ? "Phone and email reminders aren't on yet." : !pushReady ? "Phone reminders aren't on yet." : "Email reminders aren't on yet."}{" "}
              They wait in each client&apos;s app until they are.
            </p>
          )}
          {held > 0 && <p className="lv-msg err">{held === 1 ? "One reminder needs" : `${held} reminders need`} a look before you can save.</p>}
          {err && <p className="lv-msg err" role="alert">{err}</p>}
        </>
      }
      phone={<section aria-label="Your phone" style={{ marginBottom: 14 }}><PhonePush ready={pushReady} vapidKey={vapidKey} who="rhys" /></section>}
      messages={<AutoMessages rules={rules} lock={base.find((a) => a.id === "auto_rhys")!} whatsappOn={whatsappOn} />}
      toast={toast}
    />
  );
}
