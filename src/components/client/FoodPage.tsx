"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ClientShell, ProtoBar } from "./ClientShell";
import "./plans.css";
import "./workout.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { compareToTarget, dayTotals, diffText, foodSwaps, itemMacros, mealTotals, roundMacros, swapKey, withSwaps, type MealItem } from "@/domain/nutrition/meal-plans";
import { COFID_ATTRIBUTION, foodIndex } from "@/domain/nutrition/foods";
import { nutrition } from "@/prototype/fixtures";
import { useMeals } from "@/prototype/plans-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";

const g = (n: number) => `${Math.round(n)}g`;

/** The client's meal plan from Rhys, with swaps that keep the numbers the same. */
export function FoodPage() {
  const { emit } = useFeedback();
  const [state, setState, hydrated] = useMeals();
  const [dayType, setDayType] = useState("training");
  const [swapping, setSwapping] = useState<{ key: string; item: MealItem } | null>(null);
  const foods = foodIndex(state.labelFoods);
  const plan = state.plans[DEMO_CLIENT_ID]?.published;
  const mySwaps = state.swaps[DEMO_CLIENT_ID] ?? {};
  const target = nutrition.find((t) => t.id === dayType)!;
  const base = plan?.body.days.find((d) => d.dayType === dayType);
  const day = base ? withSwaps(base, mySwaps) : null;
  const checks = day ? compareToTarget(dayTotals(day, foods), target) : [];
  const swapsToday = Object.keys(mySwaps).filter((k) => k.startsWith(`${dayType}:`)).length;

  const setSwap = (key: string, item: MealItem | null) => {
    setState((s) => {
      const mine = { ...(s.swaps[DEMO_CLIENT_ID] ?? {}) };
      if (item) mine[key] = item; else delete mine[key];
      return { ...s, swaps: { ...s.swaps, [DEMO_CLIENT_ID]: mine } };
    });
  };

  return (
    <ClientShell active="food">
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/coach/plans?tab=meals", label: "Rhys builds it →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section">
        <div className="label accent">Food</div>
        <h1 className="d-xl" style={{ margin: "8px 0 14px" }}>Your meal plan</h1>
        <div className="fd-days" role="radiogroup" aria-label="Day">
          {nutrition.map((t) => (
            <button key={t.id} role="radio" aria-checked={dayType === t.id} onClick={() => { setDayType(t.id); emit("selection"); }}>{t.label}</button>
          ))}
        </div>
      </section>

      {!hydrated ? <div style={{ minHeight: 480 }} /> : !plan || !day ? (
        <section className="section"><p className="fr-empty" style={{ marginTop: 14 }}>Rhys hasn&apos;t set a meal plan for you. Your numbers are on Today: hit those however suits you.</p></section>
      ) : (
        <>
          <section className="section" aria-label="Plan against your numbers">
            <div className="fd-check">
              {checks.map((c) => (
                <div key={c.macro}>
                  <div className="v num">{c.planned}<small>/{c.target}g</small></div>
                  <div className="k">{c.macro}</div>
                  <div className="d">{c.ok ? "On your numbers" : diffText(c)}</div>
                </div>
              ))}
            </div>
            {plan.body.note && <p className="fd-meal-note" style={{ marginTop: 10 }}>{plan.body.note}</p>}
          </section>

          <section className="section" aria-label="Meals">
            {day.meals.map((m) => {
              const t = roundMacros(mealTotals(m, foods));
              return (
                <div key={m.id} className="fd-meal">
                  <div className="fd-meal-top">
                    <span className="fd-meal-t">{m.title}</span>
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
                </div>
              );
            })}
            {swapsToday > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
                <span className="t-xs muted">{swapsToday} swap{swapsToday === 1 ? "" : "s"} on {target.label.toLowerCase()}s. Rhys can see them.</span>
                <button className="btn btn-ghost t-xs" onClick={() => { Object.keys(mySwaps).filter((k) => k.startsWith(`${dayType}:`)).forEach((k) => setSwap(k, null)); emit("confirm"); }}>Back to Rhys&apos;s plan</button>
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
              <motion.div className="scrim" key="fscrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSwapping(null)} />
              <motion.div className="sheet" key="fsheet" role="dialog" aria-label={`Swap ${from.name}`} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%" }} exit={{ y: "100%", x: "-50%" }} transition={spring.snap}>
                <div className="grab" />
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
                            <span className="rs num" style={{ display: "block" }}>{changeText(o.change)}</span>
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
