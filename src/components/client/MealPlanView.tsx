"use client";

import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { Empty, PageHeader, backTo } from "@/components/client/ui/Ui";
import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ClientShell } from "./ClientShell";
import "./plans.css";
import "./workout.css";
import { Pressable } from "@/components/motion/primitives";
import { useToast } from "@/components/feedback/Toast";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { tween } from "@/lib/motion/tokens";
import { compareToTarget, dayTotals, diffText, foodSwaps, itemMacros, mealTotals, roundMacros, swapKey, withSwaps, type Food, type MealItem, type MealPlanBody } from "@/domain/nutrition/meal-plans";
import type { DayTypeTarget } from "@/domain/nutrition/macros";

import { targetKcal } from "@/domain/nutrition/food-left";
import { COFID_ATTRIBUTION } from "@/domain/nutrition/foods";

const g = (n: number) => `${Math.round(n)}g`;

export interface MealPlanViewProps {
  /** Rhys's published plan, or null */
  plan: { body: MealPlanBody } | null;
  foods: Record<string, Food>;
  targets: DayTypeTarget[];
  /** this client's swaps, keyed by swapKey */
  swaps: Record<string, MealItem>;
  /** swap an item (null puts Rhys's back); returns an error or null */
  onSwap: (key: string, item: MealItem | null) => Promise<string | null>;
  hydrated: boolean;
  live?: boolean;
  protoBar?: ReactNode;
}

/** The client's meal plan from Rhys, with swaps that keep the numbers the same. */
export function MealPlanView({ plan, foods, targets, swaps: mySwaps, onSwap, hydrated, live = false, protoBar }: MealPlanViewProps) {
  const { emit } = useFeedback();
  const [dayType, setDayType] = useState(targets[0]?.id ?? "training");
  const [swapping, setSwapping] = useState<{ key: string; item: MealItem } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const toast = useToast();
  const target = targets.find((t) => t.id === dayType);
  const base = plan?.body.days.find((d) => d.dayType === dayType);
  const day = base ? withSwaps(base, mySwaps) : null;
  const checks = day && target ? compareToTarget(dayTotals(day, foods), target) : [];
  const swapsToday = Object.keys(mySwaps).filter((k) => k.startsWith(`${dayType}:`)).length;
  const setSwap = async (key: string, item: MealItem | null) => { const err = await onSwap(key, item); setError(err); };

  useDismiss(!!swapping, () => setSwapping(null));
  return (
    <ClientShell active="food" live={live}>
      {protoBar}
      <PageHeader back={backTo("food", !!live)} title="Your meal plan" />
      <section className="section">
        <div className="fd-days" role="radiogroup" aria-label="Day">
          {targets.map((t) => (
            <button key={t.id} role="radio" aria-checked={dayType === t.id} onClick={() => { setDayType(t.id); emit("selection"); }}>{t.label}</button>
          ))}
        </div>
      </section>

      {!hydrated ? <div style={{ minHeight: 480 }} /> : !plan || !day ? (
        <section className="section"><Empty>Rhys hasn&apos;t set a meal plan for you. Your numbers are on Today: hit those however suits you.</Empty></section>
      ) : (
        <>
          <section className="section" aria-label="Plan against your numbers">
            <div className="fd-check">
              {checks.map((c) => (
                <div key={c.macro}>
                  <div className="v num">{c.planned}<small>/{c.target}g</small></div>
                  <div className="k">{c.macro}</div>
                  {!c.ok && <div className="d">{diffText(c)}</div>}
                </div>
              ))}
            </div>
            {plan.body.note && <p className="fd-meal-note" style={{ marginTop: 10 }}>{plan.body.note}</p>}
            {error && <p className="fd-meal-note" role="alert" style={{ marginTop: 10, color: "var(--attention)" }}>{error}</p>}
          </section>

          <section className="section" aria-label="Meals">
            {day.meals.map((m, index) => {
              const through = roundMacros(dayTotals({ ...day, meals: day.meals.slice(0, index + 1) }, foods));
              const balance = (n: number, unit: string) => n < 0 ? `${-n}${unit} over` : `${n}${unit} left`;
              const t = roundMacros(mealTotals(m, foods));
              return (
                <article key={m.id} aria-label={m.title} className="fd-meal">
                  <div className="fd-meal-top">
                    <h2 className="fd-meal-t">{m.title}</h2>
                    <strong className="num">{t.kcal} kcal</strong>
                    <span className="fd-meal-m num">{m.time ? `${m.time} · ` : ""}P{t.protein} C{t.carbs} F{t.fat}</span>
                  </div>
                  {m.note && <p className="fd-meal-note">{m.note}</p>}
                  <ul className="fd-items">
                    {m.items.map((it, i) => {
                      const f = foods[it.foodId];
                      if (!f) return null;
                      const key = swapKey(dayType, m.id, i);
                      const mm = roundMacros(itemMacros(f, it.grams));
                      return (
                        <li key={key} className={`fd-item ${mySwaps[key] ? "swapped" : ""}`}>
                          <div>
                            <div className="rt">{it.grams}g {f.name.toLowerCase()}</div>
                            <div className="rs num">P{mm.protein} C{mm.carbs} F{mm.fat} · {mm.kcal} kcal</div>
                          </div>
                          <Pressable className="sw" aria-label={`Swap ${f.name}`} onClick={() => setSwapping({ key, item: it })}>Swap</Pressable>
                        </li>
                      );
                    })}
                  </ul>
                  {target && <div className="meal-balance num">
                    <strong>After {m.title.toLowerCase()} on plan · {balance(targetKcal(target) - through.kcal, " kcal")}</strong>
                    <div>Protein {balance(target.proteinG - through.protein, "g")} · Carbs {balance(target.carbsG - through.carbs, "g")} · Fat {balance(target.fatG - through.fat, "g")}</div>
                  </div>}
                </article>
              );
            })}
            {swapsToday > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
                <span className="t-xs muted">{swapsToday} swap{swapsToday === 1 ? "" : "s"} on {(target?.label ?? "this day").toLowerCase()}s. Rhys can see them.</span>
                {resetting ? (
                  <span className="xx-confirm">
                    <button className="xx-link" onClick={() => setResetting(false)}>Keep them</button>
                    <Pressable className="btn btn-line xx-yes" feedback={null} onClick={async () => {
                      emit("confirm");
                      setResetting(false);
                      const n = swapsToday;
                      for (const k of Object.keys(mySwaps).filter((x) => x.startsWith(`${dayType}:`))) await setSwap(k, null);
                      toast({ title: "Back to Rhys's plan", body: `${n} swap${n === 1 ? "" : "s"} undone on ${(target?.label ?? "this day").toLowerCase()}s.` });
                    }}>Undo {swapsToday === 1 ? "it" : `all ${swapsToday}`}</Pressable>
                  </span>
                ) : <button className="xx-link" onClick={() => setResetting(true)}>Back to Rhys&apos;s plan</button>}
              </div>
            )}
            <p className="fd-src">Numbers per 100g from {COFID_ATTRIBUTION} Anything marked &quot;label&quot; is from the packet.</p>
          </section>
        </>
      )}

      <AnimatePresence>
        {swapping && (() => {
          const orig = base!.meals.flatMap((m) => m.items.map((it, i) => ({ key: swapKey(dayType, m.id, i), it }))).find((x) => x.key === swapping.key)!.it;
          const from = foods[swapping.item.foodId]!;
          const opts = foodSwaps(swapping.item, foods);
          const isSwapped = !!mySwaps[swapping.key];
          return (
            <>
              <motion.div className="scrim" key="fscrim" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.sheet.in }} exit={{ opacity: 0, transition: tween.sheet.out }} onClick={() => setSwapping(null)} />
              <motion.div className="sheet" key="fsheet" role="dialog" aria-modal="true" aria-label={`Swap ${from.name}`} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%", transition: tween.sheet.in }} exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}>
                <div className="grab" />
                <CloseX onClose={() => setSwapping(null)} />
                <div className="info">
                  <div className="label">Swap {swapping.item.grams}g {from.name.toLowerCase()}</div>
                  <p className="t-s muted" style={{ margin: "6px 0 0" }}>Amounts are worked out so the {from.group === "veg" ? "portion" : "main macro"} stays the same. What else changes is shown.</p>
                  {isSwapped && (
                    <button className="btn btn-line btn-block" style={{ marginTop: 12 }} onClick={() => { setSwap(swapping.key, null); setSwapping(null); emit("confirm"); }}>
                      Back to {orig.grams}g {foods[orig.foodId]!.name.toLowerCase()}
                    </button>
                  )}
                  <ul className="fd-sheet-list">
                    {opts.map((o) => (
                      <li key={o.food.id}>
                        <Pressable className="fd-opt" feedback={null} onClick={() => {
                          emit("confirm");
                          setSwap(swapping.key, o.food.id === orig.foodId && o.grams === orig.grams ? null : { foodId: o.food.id, grams: o.grams });
                          setSwapping(null);
                        }}>
                          <span>
                            <span className="rt" style={{ display: "block" }}>{o.food.name}</span>
                            <span className="rs num" style={{ display: "block" }}>{changeText(o.change)}{o.food.source === "label" ? " · label" : ""}</span>
                          </span>
                          <span className="g num">{o.grams}g</span>
                        </Pressable>
                      </li>
                    ))}
                  </ul>
                </div>
              </motion.div>
            </>
          );
        })()}
      </AnimatePresence>
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}

function changeText(c: { protein: number; carbs: number; fat: number; kcal: number }) {
  const parts = (["protein", "carbs", "fat"] as const).filter((k) => Math.abs(c[k]) >= 2).map((k) => `${c[k] > 0 ? "+" : "−"}${g(Math.abs(c[k]))} ${k}`);
  return parts.length ? `${parts.join(", ")} · ${c.kcal > 0 ? "+" : c.kcal < 0 ? "−" : ""}${Math.abs(c.kcal)} kcal` : "Same macros, near enough";
}
