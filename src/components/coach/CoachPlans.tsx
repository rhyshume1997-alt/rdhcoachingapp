"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./plans.css";
import "@/components/client/plans.css";
import { CoachRail } from "./CoachRail";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { assessPhase, overall, position, type Roadmap } from "@/domain/coaching/roadmap";
import { RoadmapEditorView } from "./RoadmapEditorView";
import { makeLabelFood, type MealPlanBody } from "@/domain/nutrition/meal-plans";
import { foodIndex } from "@/domain/nutrition/foods";
import { MealPlanEditorView } from "./MealPlanEditorView";
import { coachClients, nutrition, TODAY } from "@/prototype/fixtures";
import { LIFT_HISTORY } from "@/prototype/from-rhys";
import { WEEKS } from "@/prototype/plans";
import { resetMeals, resetRoadmaps, useMeals, useRoadmaps } from "@/prototype/plans-store";
import { useCoachSetup } from "@/prototype/setup-store";

export type PlansTab = "roadmap" | "meals";
const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Rhys's per-client plans: the roadmap (with how it's going) and the meal plan. */
export function CoachPlans({ clientId, tab }: { clientId: string; tab: PlansTab }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [setup] = useCoachSetup();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const client = coachClients.find((c) => c.id === clientId) ?? coachClients[0]!;
  const first = client.name.split(" ")[0]!;
  const go = (c: string, t: PlansTab) => router.replace(`/coach/plans?client=${c}&tab=${t}`);

  return (
    <div className="cw cs cu cp">
      <CoachRail current="plans" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Per client</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Roadmaps &amp; meal plans</h1>
            <div className="sub">The phases you&apos;ve planned, whether each one is working, and what they eat.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetRoadmaps(); resetMeals(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        <div className="cp-bar">
          <label className="cs-field inline"><span>Client</span>
            <select value={client.id} onChange={(e) => { go(e.target.value, tab); emit("selection"); }} aria-label="Client">
              {coachClients.map((c) => <option key={c.id} value={c.id}>{c.name} · {setup.tiers.find((t) => t.id === setup.clientTier[c.id])?.name ?? "No tier"}</option>)}
            </select>
          </label>
          <div className="cs-tabs" role="tablist" style={{ marginTop: 0, borderBottom: 0 }}>
            <button role="tab" aria-selected={tab === "roadmap"} onClick={() => go(client.id, "roadmap")}>Roadmap</button>
            <button role="tab" aria-selected={tab === "meals"} onClick={() => go(client.id, "meals")}>Meal plan</button>
          </div>
        </div>
        {tab === "roadmap" ? <RoadmapEditor clientId={client.id} first={first} flash={flash} /> : <MealEditor clientId={client.id} first={first} flash={flash} />}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- roadmap ---------------- */

function RoadmapEditor({ clientId, first, flash }: { clientId: string; first: string; flash: (t: string) => void }) {
  const [all, setAll, hydrated] = useRoadmaps();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const r = all[clientId] ?? null;
  const save = (next: Roadmap) => setAll((a) => ({ ...a, [clientId]: next }));
  const pos = r ? position(r, TODAY) : null;
  const current = pos?.state === "in" ? pos.phase : null;
  const results = current ? assessPhase(current, WEEKS[clientId] ?? [], { today: TODAY, lifts: clientId === "c1" ? LIFT_HISTORY : undefined, showWeight: true, forClient: false }) : [];
  return (
    <RoadmapEditorView
      value={r} onChange={save} onStart={(next) => { save(next); flash(`Roadmap started for ${first}.`); }}
      today={TODAY} first={first} lifts={Object.values(LIFT_HISTORY).map((h) => ({ id: h.exerciseId, name: h.name }))}
      status={{ current, week: pos?.week ?? 0, results, overall: overall(results) }}
      note={`Changes show on ${first}'s roadmap straight away.`}
    />
  );
}

/* ---------------- meal plan ---------------- */

const emptyPlan = (): MealPlanBody => ({ days: nutrition.map((t) => ({ dayType: t.id, meals: [] })) });

function MealEditor({ clientId, first, flash }: { clientId: string; first: string; flash: (t: string) => void }) {
  const [state, setState, hydrated] = useMeals();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const slot = state.plans[clientId] ?? { published: null, draft: null };
  return (
    <MealPlanEditorView
      first={first} body={slot.draft ?? slot.published?.body ?? null} published={slot.published} hasDraft={!!slot.draft}
      foods={foodIndex(state.labelFoods)} labelFoods={state.labelFoods} targets={nutrition} swaps={state.swaps[clientId] ?? {}} flash={flash}
      onChange={(next) => setState((s) => ({ ...s, plans: { ...s.plans, [clientId]: { ...(s.plans[clientId] ?? { published: null, draft: null }), draft: next } } }))}
      onDiscard={() => setState((s) => ({ ...s, plans: { ...s.plans, [clientId]: { ...slot, draft: null } } }))}
      onPublish={async () => {
        setState((s) => {
          const cur = s.plans[clientId]!;
          return { ...s, plans: { ...s.plans, [clientId]: { published: { version: (cur.published?.version ?? 0) + 1, publishedAt: new Date().toISOString(), body: cur.draft ?? cur.published?.body ?? emptyPlan() }, draft: null } } };
        });
        return null;
      }}
      onAddLabelFood={async (f) => { setState((s) => ({ ...s, labelFoods: [...s.labelFoods, makeLabelFood(newId("label"), f)] })); return null; }}
    />
  );
}
