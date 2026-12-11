"use client";

import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./plans.css";
import "@/components/client/plans.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import type { DayTypeTarget } from "@/domain/nutrition/macros";
import {
  checkPlan, compareToTarget, dayTotals, diffText, GROUP_LABEL, itemMacros, labelFoodProblems, mealTotals, roundMacros,
  type Food, type FoodGroup, type MealItem, type MealPlanBody, type Per100g,
} from "@/domain/nutrition/meal-plans";
import { COFID_ATTRIBUTION } from "@/domain/nutrition/foods";

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/* ---------------- meal plan ---------------- */

export interface MealPlanEditorProps {
  first: string;
  /** what Rhys is editing: the draft if there is one, else the published plan */
  body: MealPlanBody | null;
  published: { version: number; body: MealPlanBody } | null;
  hasDraft: boolean;
  foods: Record<string, Food>;
  labelFoods: Food[];
  targets: DayTypeTarget[];
  /** the client's swaps on the published plan, keyed by swapKey */
  swaps: Record<string, MealItem>;
  onChange: (next: MealPlanBody) => void;
  onDiscard: () => void;
  /** returns an error, or null once it's live */
  onPublish: () => Promise<string | null>;
  onAddLabelFood: (f: { name: string; group: FoodGroup; per100g: Per100g; sourceRef: string }) => Promise<string | null>;
  flash: (text: string) => void;
  /** e.g. "Saving…" or "Draft saved" (live) */
  saveState?: string;
}

/** Rhys's meal plan editor for one client. Shared by demo and live. */
export function MealPlanEditorView({ first, body: current, published, hasDraft, foods, labelFoods, targets, swaps: swapMap, onChange, onDiscard, onPublish, onAddLabelFood, flash, saveState }: MealPlanEditorProps) {
  const { emit } = useFeedback();
  const [dayType, setDayType] = useState(targets[0]?.id ?? "training");
  const [confirm, setConfirm] = useState(false);
  useDismiss(confirm, () => setConfirm(false));
  const sub = useSubmitState({ isOk: (r) => !r });
  const busy = sub.busy;
  const emptyPlan = (): MealPlanBody => ({ days: targets.map((t) => ({ dayType: t.id, meals: [] })) });
  const body = current ?? emptyPlan();
  const edit = (fn: (b: MealPlanBody) => void) => {
    const next = structuredClone(body);
    fn(next);
    if (!next.days.find((d) => d.dayType === dayType)) next.days.push({ dayType, meals: [] });
    onChange(next);
  };
  if (!targets.length) return <p className="t-s muted">Set {first}&apos;s food targets first. The plan is checked against them.</p>;
  const day = body.days.find((d) => d.dayType === dayType) ?? { dayType, meals: [] };
  const target = targets.find((t) => t.id === dayType) ?? targets[0]!;
  const checks = compareToTarget(dayTotals(day, foods), target);
  const check = checkPlan(body, foods, targets);
  const other = targets.find((t) => t.id !== dayType);
  const swaps = Object.entries(swapMap);
  const groups = Object.keys(GROUP_LABEL) as FoodGroup[];

  const editDay = (fn: (d: MealPlanBody["days"][number]) => void) => edit((b) => {
    let d = b.days.find((x) => x.dayType === dayType);
    if (!d) { d = { dayType, meals: [] }; b.days.push(d); }
    fn(d);
  });

  const publish = async () => {
    const err = await sub.run(() => onPublish().catch(() => "That didn't go. Check your signal and try again."));
    if (err === undefined) return;
    if (err) { flash(err); return; }
    flash(`Published. ${first} has the new plan.`);
    // the modal waits so the green "Published" is seen
    window.setTimeout(() => setConfirm(false), submitTok.seeMs);
  };

  return (
    <div className="cp-meals">
      <div className={`cs-status ${hasDraft ? "draft" : ""}`}>
        <span>{hasDraft ? `Edited. ${first} still has ${published ? `v${published.version}` : "nothing"} until you publish.` : published ? `Live for ${first} · v${published.version}. Edit anything and it saves as a draft.` : `No plan for ${first} yet. Add a meal to start.`}{saveState ? ` ${saveState}` : ""}</span>
        {hasDraft && <>
          <button className="btn btn-ghost" onClick={onDiscard}>Throw away changes</button>
          <Pressable className="btn btn-accent" feedback="selection" onClick={() => setConfirm(true)}>Publish</Pressable>
        </>}
      </div>

      <div className="cp-daybar">
        <div className="fd-days" role="radiogroup" aria-label="Day type">
          {targets.map((t) => <button key={t.id} role="radio" aria-checked={dayType === t.id} onClick={() => setDayType(t.id)}>{t.label}</button>)}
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
        {other && <button className="btn btn-ghost t-xs" onClick={() => {
          const src = body.days.find((d) => d.dayType === other.id);
          if (!src?.meals.length) return;
          editDay((d) => { d.meals = structuredClone(src.meals); });
          flash(`Copied ${other.label.toLowerCase()} meals. Adjust the carbs to fit.`);
        }}>Copy {other.label.toLowerCase()}</button>}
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
        <LabelFood labelFoods={labelFoods} onAdd={onAddLabelFood} flash={flash} />
        <section aria-label={`${first}'s swaps`}>
          <div className="label" style={{ marginBottom: 8 }}>{first}&apos;s swaps</div>
          {swaps.length === 0 ? <p className="t-xs dim">None. When {first} swaps a food it shows here.</p> : (
            <ul className="cu-sent">
              {swaps.map(([k, it]) => {
                const [dt, mealId, idx] = k.split(":");
                const orig = published?.body.days.find((d) => d.dayType === dt)?.meals.find((m) => m.id === mealId);
                const o = orig?.items[Number(idx)];
                return <li key={k}><b>{orig?.title ?? "Meal"}</b> · {targets.find((t) => t.id === dt)?.label}<div>{o ? `${o.grams}g ${foods[o.foodId]?.name.toLowerCase()}` : "?"} → {it.grams}g {foods[it.foodId]?.name.toLowerCase()}</div></li>;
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
            <motion.div className="cs-modal" role="dialog" aria-modal="true" aria-label="Publish meal plan" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={spring.snap}>
              <CloseX onClose={() => setConfirm(false)} />
              <div className="label accent">{first} · meal plan</div>
              <h2 className="d-m" style={{ margin: "6px 0 14px" }}>Publish v{(published?.version ?? 0) + 1}?</h2>
              {check.errors.length > 0 && <><p className="t-s" style={{ color: "var(--attention)", margin: "0 0 8px" }}>Sort these first:</p><ul className="cs-problems">{check.errors.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {check.errors.length === 0 && check.warnings.length > 0 && <><p className="t-s muted" style={{ margin: "0 0 8px" }}>Worth a look, but you can still publish:</p><ul className="cs-problems">{check.warnings.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {check.errors.length === 0 && check.warnings.length === 0 && <p className="t-s muted" style={{ margin: 0 }}>Both days are within range of {first}&apos;s targets.</p>}
              <p className="t-xs dim" style={{ margin: "12px 0 0" }}>Any swaps {first} has made stay in place if that meal and food are still there.</p>
              <div className="cs-modal-go">
                <button className="btn btn-line" onClick={() => setConfirm(false)}>Back</button>
                <SubmitButton type="button" phase={sub.phase} disabled={check.errors.length > 0 && sub.phase === "idle"} onClick={() => void publish()} busyLabel="Publishing…" doneLabel="Published">Publish</SubmitButton>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function LabelFood({ labelFoods, onAdd, flash }: { labelFoods: Food[]; onAdd: MealPlanEditorProps["onAddLabelFood"]; flash: (t: string) => void }) {
  const [f, setF] = useState({ name: "", group: "protein" as FoodGroup, sourceRef: "", protein: "", carbs: "", fat: "", kcal: "" });
  const [tried, setTried] = useState(false);
  const per100g = { protein: parseFloat(f.protein), carbs: parseFloat(f.carbs), fat: parseFloat(f.fat), kcal: parseFloat(f.kcal), fibre: null };
  const problems = labelFoodProblems({ name: f.name, sourceRef: f.sourceRef, per100g });
  const add = async () => {
    setTried(true);
    if (problems.length) return;
    const err = await onAdd({ name: f.name.trim(), group: f.group, per100g, sourceRef: f.sourceRef.trim() });
    if (err) { flash(err); return; }
    flash(`${f.name.trim()} added. It's in the food list now.`);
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
      {labelFoods.length > 0 && <p className="t-xs muted" style={{ marginTop: 8 }}>Your label foods: {labelFoods.map((x) => x.name).join(", ")}</p>}
    </section>
  );
}
