"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { CoachRail } from "./CoachRail";
import { CoachGoalsView } from "./CoachGoalsView";
import { spring } from "@/lib/motion/tokens";
import { coachClients, TODAY } from "@/prototype/fixtures";
import { resetExtras, useExtras } from "@/prototype/extras-store";

const nameOf = (id: string) => coachClients.find((c) => c.id === id)?.name ?? "Client";

/** The demo goals and cardio page: the shared view, kept in this browser. */
export function CoachGoals() {
  const [x, setX, hydrated] = useExtras();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const cardio = coachClients.filter((c) => c.status === "active").map((c) => ({ clientId: c.id, name: c.name, target: x.cardioTarget[c.id] ?? 0, entries: x.cardio.filter((e) => e.clientId === c.id) }));

  return (
    <div className="cw cs cu au cg">
      <CoachRail current="goals" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Clients</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Goals & cardio</h1>
            <div className="sub">Goals clients set themselves, waiting for a yes from you. And the cardio they do outside the plan.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetExtras(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        {!hydrated ? <div style={{ minHeight: 400 }} /> : (
          <CoachGoalsView
            today={TODAY} goals={x.goals} nameOf={nameOf} cardio={cardio} flash={flash}
            onAgree={async (g, note) => { setX((s) => ({ ...s, goals: s.goals.map((y) => (y.id === g.id ? { ...y, status: "agreed" as const, rhysNote: note || undefined } : y)) })); return null; }}
            onTarget={(id, m) => setX((s) => ({ ...s, cardioTarget: { ...s.cardioTarget, [id]: m } }))}
          />
        )}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
