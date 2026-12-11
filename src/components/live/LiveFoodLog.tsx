"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FoodBars } from "@/components/client/FoodBars";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { tween } from "@/lib/motion/tokens";
import { bar, canSwitchDay, eatenFrom, entryProblems, kcalOf, targetKcal, type DayType, type FoodEntry, type Targets } from "@/domain/nutrition/food-left";
import { addFoodAction, removeFoodAction } from "@/server/actions/client";
import "@/components/client/workout.css";

const fmt = (n: number) => n.toLocaleString("en-GB");
const intOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const macroLine = (e: FoodEntry) => (e.kind === "kcal" ? "Calories only" : [e.proteinG ? `${e.proteinG}g P` : null, e.carbsG ? `${e.carbsG}g C` : null, e.fatG ? `${e.fatG}g F` : null].filter(Boolean).join(" · ") || "–");

/**
 * The Food tab's top half: today's bars draining as the client adds what they've eaten, the
 * entries with undo, and the day type (training or rest) with a switch when Rhys set both.
 * Every add and undo buzzes in the tap; nothing here ever praises eating less.
 */
export function LiveFoodLog({ today, entries: initial, targets, dayType: suggested }: { today: string; entries: FoodEntry[]; targets: Targets; dayType: DayType }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [entries, setEntries] = useState(initial);
  // undos still on their way to the server: a refresh that lands first mustn't bring them back
  const removing = useRef(new Set<string>());
  useEffect(() => setEntries(initial.filter((e) => !removing.current.has(e.id))), [initial]);
  const [day, setDay] = useState<DayType>(suggested);
  const key = `rdh:daytype:${today}`;
  useEffect(() => {
    const saved = localStorage.getItem(key);
    if (saved === "training" || saved === "rest") setDay(saved);
  }, [key]);
  const pick = (d: DayType) => { emit("selection"); setDay(d); try { localStorage.setItem(key, d); } catch { /* fine */ } };
  const [open, setOpen] = useState(false);

  const target = targets[day];
  const eaten = eatenFrom(entries);

  const remove = async (e: FoodEntry) => {
    removing.current.add(e.id);
    setEntries((xs) => xs.filter((x) => x.id !== e.id));
    const r = await removeFoodAction(e.id).catch(() => ({ ok: false, error: undefined as string | undefined }));
    removing.current.delete(e.id);
    if (!r.ok) {
      setEntries((xs) => (xs.some((x) => x.id === e.id) ? xs : [...xs, e].sort((a, b) => a.at.localeCompare(b.at))));
      toast({ title: "Couldn't undo that", body: r.error ?? "Try again in a moment." });
    }
  };
  const undo = (e: FoodEntry) => { emit("confirm"); void remove(e); };

  const added = (e: FoodEntry) => {
    const next = [...entries, e];
    setEntries(next);
    const k = bar("kcal", targetKcal(target), eatenFrom(next).kcal);
    toast({ title: "Added", body: `${fmt(e.kcal)} kcal. ${k.text}.`, action: { label: "Undo", onClick: () => undo(e) } });
  };

  return (
    <>
      <div className="fl-day">
        {canSwitchDay(targets) ? (
          <div className="seg" role="radiogroup" aria-label="Today's targets">
            {(["training", "rest"] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={day === d} onClick={() => pick(d)}>{d === "training" ? "Training day" : "Rest day"}</button>
            ))}
          </div>
        ) : <span className="label">{day === "training" ? "Training day" : "Rest day"}</span>}
      </div>
      <FoodBars target={target} eaten={eaten} />
      <Pressable className="btn btn-accent btn-lg btn-block fl-add" feedback="selection" onClick={() => setOpen(true)}>Add food</Pressable>

      {entries.length > 0 && (
        <>
          <div className="sec-head" style={{ marginTop: 22 }}><span className="label">Logged today</span><span className="t-xs dim num">{fmt(eaten.kcal)} kcal</span></div>
          <ul className="fl-list" aria-label="Logged today">
            {entries.map((e) => (
              <li key={e.id}>
                <span className="t">{e.at || "–"}</span>
                <span className="m">{e.kind === "total" ? "Day's totals" : macroLine(e)}</span>
                <span className="k">{fmt(e.kcal)} kcal</span>
                <button type="button" className="fl-undo" onClick={() => undo(e)} aria-label={`Undo ${fmt(e.kcal)} kcal${e.at ? ` from ${e.at}` : ""}`}>Undo</button>
              </li>
            ))}
          </ul>
        </>
      )}

      <AddSheet open={open} onClose={() => setOpen(false)} onAdded={(e) => { added(e); setOpen(false); }} />
    </>
  );
}

function AddSheet({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (e: FoodEntry) => void }) {
  const { emit } = useFeedback();
  const [mode, setMode] = useState<"macros" | "kcal">("macros");
  const [p, setP] = useState(""), [c, setC] = useState(""), [f, setF] = useState(""), [k, setK] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setP(""); setC(""); setF(""); setK(""); setErr(null); } }, [open]);

  const v = mode === "kcal" ? { kind: "kcal" as const, kcal: intOrNull(k) } : { kind: "macros" as const, proteinG: intOrNull(p), carbsG: intOrNull(c), fatG: intOrNull(f) };
  const preview = mode === "macros" ? kcalOf(Number(p) || 0, Number(c) || 0, Number(f) || 0) : Number(k) || 0;

  const add = async () => {
    const problem = entryProblems(v);
    if (problem) { emit("warning"); setErr(problem); return; }
    emit("confirm");
    setBusy(true);
    const r = await addFoodAction(v);
    setBusy(false);
    if (r.ok) onAdded(r.entry);
    else setErr(r.error);
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" key="fl-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.sheet.in }} exit={{ opacity: 0, transition: tween.sheet.out }} onClick={onClose} />
          <motion.div className="sheet fl-sheet" key="fl-sheet" role="dialog" aria-label="Add food" initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%", transition: tween.sheet.in }} exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}>
            <div className="grab" />
            <div className="info">
              <div className="label">Add food</div>
              <div className="seg" role="radiogroup" aria-label="What you know">
                <button type="button" role="radio" aria-checked={mode === "macros"} onClick={() => { emit("selection"); setMode("macros"); setErr(null); }}>Macros</button>
                <button type="button" role="radio" aria-checked={mode === "kcal"} onClick={() => { emit("selection"); setMode("kcal"); setErr(null); }}>Calories only</button>
              </div>
              <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
                {mode === "macros" ? (
                  <div className="lv-grid3">
                    <label className="st-field"><span>Protein (g)</span><input name="protein" inputMode="numeric" pattern="[0-9]*" value={p} onChange={(e) => setP(e.target.value)} autoFocus /></label>
                    <label className="st-field"><span>Carbs (g)</span><input name="carbs" inputMode="numeric" pattern="[0-9]*" value={c} onChange={(e) => setC(e.target.value)} /></label>
                    <label className="st-field"><span>Fat (g)</span><input name="fat" inputMode="numeric" pattern="[0-9]*" value={f} onChange={(e) => setF(e.target.value)} /></label>
                  </div>
                ) : (
                  <label className="st-field" style={{ marginBottom: 10 }}><span>Calories</span><input name="kcal" inputMode="numeric" pattern="[0-9]*" value={k} onChange={(e) => setK(e.target.value)} autoFocus /></label>
                )}
                <p className="fl-sum">{mode === "macros" ? <>That&apos;s <b className="num">{fmt(preview)}</b> kcal (4 per gram of protein and carbs, 9 per gram of fat).</> : <>Calories only fills the calories bar, not the macros.</>}</p>
                {err && <p className="lv-err" role="alert">{err}</p>}
                <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={busy}>{busy ? "Adding…" : "Add it"}</button>
              </form>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
