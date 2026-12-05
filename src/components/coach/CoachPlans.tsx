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
import {
  assessPhase, defaultAims, endsOn, OVERALL_LABEL, overall, PHASE_LABEL, phaseState, position, roadmapProblems, STATUS_LABEL, WEIGHT_RANGE,
  type Aim, type AimKind, type Phase, type PhaseKind, type Roadmap,
} from "@/domain/coaching/roadmap";
import {
  checkPlan, compareToTarget, dayTotals, diffText, GROUP_LABEL, itemMacros, labelFoodProblems, makeLabelFood, mealTotals, roundMacros,
  type FoodGroup, type MealPlanBody,
} from "@/domain/nutrition/meal-plans";
import { COFID_ATTRIBUTION, foodIndex } from "@/domain/nutrition/foods";
import { coachClients, nutrition, TODAY } from "@/prototype/fixtures";
import { LIFT_HISTORY } from "@/prototype/from-rhys";
import { WEEKS } from "@/prototype/plans";
import { resetMeals, resetRoadmaps, useMeals, useRoadmaps, type MealState } from "@/prototype/plans-store";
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

const AIM_LABEL: Record<AimKind, string> = { sessions: "Planned sessions done", nutrition: "Days on their numbers", steps: "Daily steps", weight: "Weight trend", checkins: "Check-ins in", lift: "A lift target" };

function RoadmapEditor({ clientId, first, flash }: { clientId: string; first: string; flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const [all, setAll, hydrated] = useRoadmaps();
  const r = all[clientId];
  const [open, setOpen] = useState<string | null>(null);
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const save = (next: Roadmap) => setAll((a) => ({ ...a, [clientId]: next }));

  if (!r) {
    return (
      <div className="cp-empty">
        <p className="t-s muted">No roadmap for {first} yet.</p>
        <Pressable className="btn btn-accent" onClick={() => { save({ showWeight: true, phases: [{ id: newId("p"), title: "First phase", kind: "fat_loss", startsOn: TODAY, weeks: 12, goal: "", aims: defaultAims("fat_loss") }] }); flash(`Roadmap started for ${first}.`); }}>Start a roadmap</Pressable>
      </div>
    );
  }

  const sorted = [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const pos = position(r, TODAY);
  const current = pos.state === "in" ? pos.phase : null;
  const results = current ? assessPhase(current, WEEKS[clientId] ?? [], { today: TODAY, lifts: clientId === "c1" ? LIFT_HISTORY : undefined, showWeight: true, forClient: false }) : [];
  const o = overall(results);
  const problems = roadmapProblems(r);
  const setPhase = (id: string, fn: (p: Phase) => Phase) => save({ ...r, phases: r.phases.map((p) => (p.id === id ? fn(p) : p)) });

  return (
    <div className="cp-cols">
      <section aria-label="Phases">
        <div className="cu-sec-head"><h2 className="d-m">Phases</h2><span className="t-xs dim">Changes show on {first}&apos;s roadmap straight away.</span></div>
        <ol className="cp-phases">
          {sorted.map((p) => {
            const st = phaseState(p, TODAY);
            const isOpen = open === p.id;
            return (
              <li key={p.id} className={`cp-phase ${isOpen ? "open" : ""}`} data-state={st}>
                <div className="cp-ph-row">
                  <span className="cp-ph-st">{st === "done" ? "Done" : st === "now" ? "Now" : "Next"}</span>
                  <input aria-label="Phase name" value={p.title} onChange={(e) => setPhase(p.id, (x) => ({ ...x, title: e.target.value }))} />
                  <select aria-label="Phase type" value={p.kind} onChange={(e) => setPhase(p.id, (x) => ({ ...x, kind: e.target.value as PhaseKind }))}>
                    {Object.entries(PHASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input aria-label="Starts" type="date" value={p.startsOn} onChange={(e) => e.target.value && setPhase(p.id, (x) => ({ ...x, startsOn: e.target.value }))} />
                  <label className="cp-weeks"><input aria-label="Weeks" type="number" min={1} max={52} value={p.weeks} onChange={(e) => setPhase(p.id, (x) => ({ ...x, weeks: Number(e.target.value) }))} /> wks</label>
                  <button className="cs-link" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}>Aims ({p.aims.length})</button>
                  <button className="cp-x" aria-label={`Remove ${p.title}`} onClick={() => { save({ ...r, phases: r.phases.filter((x) => x.id !== p.id) }); emit("confirm"); }}>×</button>
                </div>
                <input className="cp-goal" aria-label="What this phase is for" placeholder="What it's for, in a line the client sees" value={p.goal} onChange={(e) => setPhase(p.id, (x) => ({ ...x, goal: e.target.value }))} />
                {isOpen && <AimsEditor phase={p} onChange={(aims) => setPhase(p.id, (x) => ({ ...x, aims }))} />}
              </li>
            );
          })}
        </ol>
        <button className="cs-addsec" onClick={() => {
          const last = sorted.at(-1);
          const start = last ? endsOn(last) : TODAY;
          save({ ...r, phases: [...r.phases, { id: newId("p"), title: "Maintenance", kind: "maintenance", startsOn: start, weeks: 4, goal: "", aims: defaultAims("maintenance") }] });
          emit("selection");
        }}>+ Add a phase</button>
        {problems.length > 0 && <ul className="cu-problems" role="alert">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
        <label className="cs-check" style={{ marginTop: 16 }}>
          <input type="checkbox" checked={r.showWeight} onChange={(e) => save({ ...r, showWeight: e.target.checked })} />
          Show {first} the weight trend aim
        </label>
        <p className="t-xs dim" style={{ margin: "4px 0 0 26px" }}>Untick for anyone who&apos;s better off not seeing it. You still see it here.</p>
      </section>

      <aside className="cp-status" aria-label="How it's going">
        <div className="label">{current ? `${current.title} · week ${pos.week} of ${current.weeks}` : "No phase running today"}</div>
        {current && (
          <>
            <div className="rm-now" style={{ borderTop: 0, paddingTop: 8 }}>
              <div className="rm-now-top"><span className="d-s">How it&apos;s going</span><span className={`rm-overall s-${o}`}>{OVERALL_LABEL[o]}</span></div>
            </div>
            <ul className="rm-aims">
              {results.map((x) => (
                <li key={x.aim.id} className="rm-aim">
                  <span className={`rm-dot s-${x.status}`} aria-hidden />
                  <div>
                    <div className="rm-aim-top"><span className="rt">{x.label}{x.aim.kind === "weight" && !r.showWeight ? " (hidden from client)" : ""}</span><span className={`rm-st s-${x.status}`}>{STATUS_LABEL[x.status]}</span></div>
                    <div className="rs num">{x.headline}</div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="t-xs dim" style={{ marginTop: 10 }}>Last two full weeks. Sessions are capped at what was planned.</p>
          </>
        )}
      </aside>
    </div>
  );
}

function AimsEditor({ phase, onChange }: { phase: Phase; onChange: (a: Aim[]) => void }) {
  const set = (id: string, patch: Partial<Aim>) => onChange(phase.aims.map((a) => (a.id === id ? ({ ...a, ...patch } as Aim) : a)));
  const have = new Set(phase.aims.map((a) => a.kind));
  const add = (kind: AimKind) => {
    const id = newId("aim");
    const [min, max] = WEIGHT_RANGE[phase.kind];
    const a: Aim =
      kind === "nutrition" ? { id, kind, daysPerWeek: 5 } : kind === "steps" ? { id, kind, perDay: 10000 } : kind === "weight" ? { id, kind, minPctPerWeek: min, maxPctPerWeek: max }
        : kind === "lift" ? { id, kind, exerciseId: "ex_hack_squat", name: "Hack Squat", targetKg: 150, reps: 8 } : { id, kind } as Aim;
    onChange([...phase.aims, a]);
  };
  return (
    <div className="cp-aims">
      {phase.aims.map((a) => (
        <div key={a.id} className="cp-aim">
          <span className="cp-aim-k">{AIM_LABEL[a.kind]}</span>
          <span className="cp-aim-v">
            {a.kind === "nutrition" && <><input type="number" min={1} max={7} value={a.daysPerWeek} aria-label="Days a week" onChange={(e) => set(a.id, { daysPerWeek: Number(e.target.value) })} /> days a week</>}
            {a.kind === "steps" && <><input type="number" step={500} value={a.perDay} aria-label="Steps a day" onChange={(e) => set(a.id, { perDay: Number(e.target.value) })} /> a day</>}
            {a.kind === "weight" && <><input type="number" step={0.05} value={a.minPctPerWeek} aria-label="Lowest % a week" onChange={(e) => set(a.id, { minPctPerWeek: Number(e.target.value) })} /> to <input type="number" step={0.05} value={a.maxPctPerWeek} aria-label="Highest % a week" onChange={(e) => set(a.id, { maxPctPerWeek: Number(e.target.value) })} /> % of bodyweight a week</>}
            {a.kind === "lift" && <>
              <select aria-label="Lift" value={a.exerciseId} onChange={(e) => set(a.id, { exerciseId: e.target.value, name: LIFT_HISTORY[e.target.value]?.name ?? e.target.value })}>
                {Object.values(LIFT_HISTORY).map((h) => <option key={h.exerciseId} value={h.exerciseId}>{h.name}</option>)}
              </select>
              <input type="number" step={2.5} value={a.targetKg} aria-label="Target kg" onChange={(e) => set(a.id, { targetKg: Number(e.target.value) })} />kg ×
              <input type="number" value={a.reps} aria-label="Reps" onChange={(e) => set(a.id, { reps: Number(e.target.value) })} /> by the end
            </>}
            {(a.kind === "sessions" || a.kind === "checkins") && <span className="t-xs dim">{a.kind === "sessions" ? "90% or more is on track. Extra never counts." : "All in is on track."}</span>}
          </span>
          <button className="cp-x" aria-label={`Remove ${AIM_LABEL[a.kind]}`} onClick={() => onChange(phase.aims.filter((x) => x.id !== a.id))}>×</button>
        </div>
      ))}
      <div className="cs-addq">
        {(Object.keys(AIM_LABEL) as AimKind[]).filter((k) => k === "lift" || !have.has(k)).map((k) => <button key={k} onClick={() => add(k)}>+ {AIM_LABEL[k]}</button>)}
      </div>
    </div>
  );
}

/* ---------------- meal plan ---------------- */

const emptyPlan = (): MealPlanBody => ({ days: nutrition.map((t) => ({ dayType: t.id, meals: [] })) });

function MealEditor({ clientId, first, flash }: { clientId: string; first: string; flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const [state, setState, hydrated] = useMeals();
  const [dayType, setDayType] = useState("training");
  const [confirm, setConfirm] = useState(false);
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const foods = foodIndex(state.labelFoods);
  const slot = state.plans[clientId] ?? { published: null, draft: null };
  const body = slot.draft ?? slot.published?.body ?? emptyPlan();
  const edit = (fn: (b: MealPlanBody) => void) => setState((s) => {
    const cur = s.plans[clientId] ?? { published: null, draft: null };
    const next = structuredClone(cur.draft ?? cur.published?.body ?? emptyPlan());
    fn(next);
    if (!next.days.find((d) => d.dayType === dayType)) next.days.push({ dayType, meals: [] });
    return { ...s, plans: { ...s.plans, [clientId]: { ...cur, draft: next } } };
  });
  const day = body.days.find((d) => d.dayType === dayType) ?? { dayType, meals: [] };
  const di = () => body.days.findIndex((d) => d.dayType === dayType);
  const target = nutrition.find((t) => t.id === dayType)!;
  const checks = compareToTarget(dayTotals(day, foods), target);
  const check = checkPlan(body, foods, nutrition);
  const other = nutrition.find((t) => t.id !== dayType)!;
  const swaps = Object.entries(state.swaps[clientId] ?? {});
  const groups = Object.keys(GROUP_LABEL) as FoodGroup[];

  const editDay = (fn: (d: MealPlanBody["days"][number]) => void) => edit((b) => {
    let d = b.days.find((x) => x.dayType === dayType);
    if (!d) { d = { dayType, meals: [] }; b.days.push(d); }
    fn(d);
  });

  const publish = () => {
    setState((s) => {
      const cur = s.plans[clientId]!;
      return { ...s, plans: { ...s.plans, [clientId]: { published: { version: (cur.published?.version ?? 0) + 1, publishedAt: new Date().toISOString(), body: cur.draft! }, draft: null } } };
    });
    setConfirm(false);
    emit("success");
    flash(`Published. ${first} has the new plan.`);
  };

  return (
    <div className="cp-meals">
      <div className={`cs-status ${slot.draft ? "draft" : ""}`}>
        <span>{slot.draft ? `Edited. ${first} still has ${slot.published ? `v${slot.published.version}` : "nothing"} until you publish.` : slot.published ? `Live for ${first} · v${slot.published.version}. Edit anything and it saves as a draft.` : `No plan for ${first} yet. Add a meal to start.`}</span>
        {slot.draft && <>
          <button className="btn btn-ghost" onClick={() => setState((s) => ({ ...s, plans: { ...s.plans, [clientId]: { ...slot, draft: null } } }))}>Throw away changes</button>
          <Pressable className="btn btn-accent" feedback="selection" onClick={() => setConfirm(true)}>Publish</Pressable>
        </>}
      </div>

      <div className="cp-daybar">
        <div className="fd-days" role="radiogroup" aria-label="Day type">
          {nutrition.map((t) => <button key={t.id} role="radio" aria-checked={dayType === t.id} onClick={() => setDayType(t.id)}>{t.label}</button>)}
        </div>
        <div className="fd-check cp-check" aria-label="Plan against targets">
          {checks.map((c) => (
            <div key={c.macro} className={c.ok ? "" : "off"}>
              <div className="v num">{c.planned}<small>/{c.target}g</small></div>
              <div className="k">{c.macro}</div>
              <div className="d">{c.ok ? "Within range" : diffText(c)}</div>
            </div>
          ))}
        </div>
        <button className="btn btn-ghost t-xs" onClick={() => {
          const src = body.days.find((d) => d.dayType === other.id);
          if (!src?.meals.length) return;
          editDay((d) => { d.meals = structuredClone(src.meals); });
          flash(`Copied ${other.label.toLowerCase()} meals. Adjust the carbs to fit.`);
        }}>Copy {other.label.toLowerCase()}</button>
      </div>

      <ol className="cp-meal-list">
        {day.meals.map((m, mi) => {
          const t = roundMacros(mealTotals(m, foods));
          return (
            <li key={m.id} className="cp-meal">
              <div className="cp-meal-head">
                <input className="cp-meal-title" aria-label="Meal name" value={m.title} onChange={(e) => editDay((d) => { d.meals[mi]!.title = e.target.value; })} />
                <input className="cp-meal-time" aria-label="Time" placeholder="Time" value={m.time ?? ""} onChange={(e) => editDay((d) => { d.meals[mi]!.time = e.target.value; })} />
                <span className="cp-meal-mac num">P{t.protein} C{t.carbs} F{t.fat} · {t.kcal} kcal</span>
                <div className="cs-acts">
                  <button disabled={mi === 0} aria-label="Move up" onClick={() => editDay((d) => { const [x] = d.meals.splice(mi, 1); d.meals.splice(mi - 1, 0, x!); })}>↑</button>
                  <button disabled={mi === day.meals.length - 1} aria-label="Move down" onClick={() => editDay((d) => { const [x] = d.meals.splice(mi, 1); d.meals.splice(mi + 1, 0, x!); })}>↓</button>
                  <button onClick={() => editDay((d) => { d.meals.splice(mi, 1); })}>Delete</button>
                </div>
              </div>
              <ul className="cp-items">
                {m.items.map((it, ii) => {
                  const f = foods[it.foodId];
                  const mm = f ? roundMacros(itemMacros(f, it.grams)) : null;
                  return (
                    <li key={ii} className="cp-item">
                      <select aria-label="Food" value={it.foodId} onChange={(e) => editDay((d) => { d.meals[mi]!.items[ii]!.foodId = e.target.value; })}>
                        {groups.map((gr) => (
                          <optgroup key={gr} label={GROUP_LABEL[gr]}>
                            {Object.values(foods).filter((x) => x.group === gr).map((x) => <option key={x.id} value={x.id}>{x.name}{x.source === "label" ? " (label)" : ""}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <label className="cp-g"><input aria-label="Grams" type="number" min={1} step={5} value={it.grams} onChange={(e) => editDay((d) => { d.meals[mi]!.items[ii]!.grams = Number(e.target.value); })} />g</label>
                      <span className="cp-item-mac num">{mm ? `P${mm.protein} C${mm.carbs} F${mm.fat}` : ""}</span>
                      <span className="cp-src" title={f?.sourceName ?? f?.sourceRef}>{f ? (f.source === "label" ? "Label" : `CoFID ${f.sourceRef}`) : ""}</span>
                      <button className="cp-x" aria-label="Remove food" onClick={() => editDay((d) => { d.meals[mi]!.items.splice(ii, 1); })}>×</button>
                    </li>
                  );
                })}
              </ul>
              <select className="cp-add-food" aria-label={`Add a food to ${m.title}`} value="" onChange={(e) => { const v = e.target.value; if (v) editDay((d) => { d.meals[mi]!.items.push({ foodId: v, grams: 100 }); }); }}>
                <option value="">+ Add a food…</option>
                {groups.map((gr) => (
                  <optgroup key={gr} label={GROUP_LABEL[gr]}>
                    {Object.values(foods).filter((x) => x.group === gr).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </li>
          );
        })}
      </ol>
      <button className="cs-addsec" onClick={() => { editDay((d) => { d.meals.push({ id: newId("m"), title: `Meal ${d.meals.length + 1}`, items: [] }); }); emit("selection"); }}>+ Add a meal</button>

      <label className="cs-field wide" style={{ marginTop: 18 }}><span>Note for {first} (shows above the plan)</span>
        <input value={body.note ?? ""} onChange={(e) => edit((b) => { b.note = e.target.value; })} placeholder="e.g. Weigh things raw unless it says cooked" />
      </label>

      <div className="cp-lower">
        <LabelFood state={state} setState={setState} flash={flash} />
        <section aria-label={`${first}'s swaps`}>
          <div className="label" style={{ marginBottom: 8 }}>{first}&apos;s swaps</div>
          {swaps.length === 0 ? <p className="t-xs dim">None. When {first} swaps a food it shows here.</p> : (
            <ul className="cu-sent">
              {swaps.map(([k, it]) => {
                const [dt, mealId, idx] = k.split(":");
                const orig = slot.published?.body.days.find((d) => d.dayType === dt)?.meals.find((m) => m.id === mealId);
                const o = orig?.items[Number(idx)];
                return <li key={k}><b>{orig?.title ?? "Meal"}</b> · {nutrition.find((t) => t.id === dt)?.label}<div>{o ? `${o.grams}g ${foods[o.foodId]?.name.toLowerCase()}` : "?"} → {it.grams}g {foods[it.foodId]?.name.toLowerCase()}</div></li>;
              })}
            </ul>
          )}
        </section>
      </div>
      <p className="fd-src">Food values: {COFID_ATTRIBUTION} Foods marked &quot;label&quot; are from a packet, entered by you.</p>

      <AnimatePresence>
        {confirm && (
          <>
            <motion.div className="cs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirm(false)} />
            <motion.div className="cs-modal" role="dialog" aria-label="Publish meal plan" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={spring.snap}>
              <div className="label accent">{first} · meal plan</div>
              <h2 className="d-m" style={{ margin: "6px 0 14px" }}>Publish v{(slot.published?.version ?? 0) + 1}?</h2>
              {check.errors.length > 0 && <><p className="t-s" style={{ color: "var(--attention)", margin: "0 0 8px" }}>Sort these first:</p><ul className="cs-problems">{check.errors.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {check.errors.length === 0 && check.warnings.length > 0 && <><p className="t-s muted" style={{ margin: "0 0 8px" }}>Worth a look, but you can still publish:</p><ul className="cs-problems">{check.warnings.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {check.errors.length === 0 && check.warnings.length === 0 && <p className="t-s muted" style={{ margin: 0 }}>Both days are within range of {first}&apos;s targets.</p>}
              <p className="t-xs dim" style={{ margin: "12px 0 0" }}>Any swaps {first} has made stay in place if that meal and food are still there.</p>
              <div className="cs-modal-go">
                <button className="btn btn-line" onClick={() => setConfirm(false)}>Back</button>
                <Pressable className="btn btn-accent" feedback={null} disabled={check.errors.length > 0} onClick={publish}>Publish</Pressable>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function LabelFood({ state, setState, flash }: { state: MealState; setState: (fn: (s: MealState) => MealState) => void; flash: (t: string) => void }) {
  const [f, setF] = useState({ name: "", group: "protein" as FoodGroup, sourceRef: "", protein: "", carbs: "", fat: "", kcal: "" });
  const [tried, setTried] = useState(false);
  const per100g = { protein: parseFloat(f.protein), carbs: parseFloat(f.carbs), fat: parseFloat(f.fat), kcal: parseFloat(f.kcal), fibre: null };
  const problems = labelFoodProblems({ name: f.name, sourceRef: f.sourceRef, per100g });
  const add = () => {
    setTried(true);
    if (problems.length) return;
    const food = makeLabelFood(newId("label"), { name: f.name, group: f.group, per100g, sourceRef: f.sourceRef });
    setState((s) => ({ ...s, labelFoods: [...s.labelFoods, food] }));
    flash(`${food.name} added. It's in the food list now.`);
    setF({ name: "", group: "protein", sourceRef: "", protein: "", carbs: "", fat: "", kcal: "" }); setTried(false);
  };
  const num = (k: "protein" | "carbs" | "fat" | "kcal", label: string) => (
    <label className="cs-field"><span>{label}</span><input inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <section aria-label="Add a food from a label">
      <div className="label" style={{ marginBottom: 4 }}>Add a food from a label</div>
      <p className="t-xs dim" style={{ margin: "0 0 10px" }}>For branded things CoFID doesn&apos;t have, like whey. Per 100g, straight off the packet.</p>
      <div className="cp-label-grid">
        <label className="cs-field wide"><span>Name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Whey, vanilla" /></label>
        <label className="cs-field"><span>Group</span><select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value as FoodGroup })}>{(Object.keys(GROUP_LABEL) as FoodGroup[]).map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select></label>
        <label className="cs-field"><span>Product</span><input value={f.sourceRef} onChange={(e) => setF({ ...f, sourceRef: e.target.value })} placeholder="Brand, size" /></label>
        {num("protein", "Protein g")}{num("carbs", "Carbs g")}{num("fat", "Fat g")}{num("kcal", "kcal")}
      </div>
      {tried && problems.length > 0 && <ul className="cu-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="cu-go" style={{ marginTop: 10 }}><button className="btn btn-line" onClick={add}>Add food</button></div>
      {state.labelFoods.length > 0 && <p className="t-xs muted" style={{ marginTop: 8 }}>Your label foods: {state.labelFoods.map((x) => x.name).join(", ")}</p>}
    </section>
  );
}
