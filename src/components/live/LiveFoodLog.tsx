"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FoodBars } from "@/components/client/FoodBars";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { submit, tween } from "@/lib/motion/tokens";
import { bar, canSwitchDay, eatenFrom, entryProblems, kcalOf, targetKcal, type DayType, type FoodEntry, type Targets } from "@/domain/nutrition/food-left";
import { addFoodAction, addScannedFoodAction, removeFoodAction } from "@/server/actions/client";
import { ScanFood } from "./ScanFood";
import { RecentChips } from "./RecentFoods";
import type { RecentFood } from "@/domain/nutrition/recent-foods";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import "@/components/client/workout.css";

const fmt = (n: number) => n.toLocaleString("en-GB");
/** An id made on the phone, so a send that's retried after a lost reply is still one entry (the server dedupes on it) */
const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);
const intOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const macroLine = (e: FoodEntry) => (e.kind === "kcal" ? "Calories only" : [e.proteinG ? `${e.proteinG}g P` : null, e.carbsG ? `${e.carbsG}g C` : null, e.fatG ? `${e.fatG}g F` : null].filter(Boolean).join(" · ") || "–");

/**
 * The Food tab's top half: today's bars draining as the client adds what they've eaten, the
 * entries with undo, and the day type (training or rest) with a switch when Rhys set both.
 * Every add and undo buzzes in the tap; nothing here ever praises eating less.
 */
export function LiveFoodLog({ today, entries: initial, targets, dayType: suggested, recent = [], openAdd = false }: { today: string; entries: FoodEntry[]; targets: Targets; dayType: DayType; recent?: RecentFood[]; openAdd?: boolean }) {
  const { emit } = useFeedback();
  const toast = useToast();
  // What the server last said, plus what this phone has done since and the server hasn't shown yet.
  // Adds and undos are kept by id until a refresh includes them, so a refresh that was already on
  // its way (from an earlier add) can never wipe a later one off the bars.
  const added = useRef(new Map<string, FoodEntry>());
  const removing = useRef(new Set<string>());
  const [tick, bump] = useState(0);
  const entries = useMemo(() => {
    for (const e of initial) added.current.delete(e.id);
    const all = [...initial, ...added.current.values()].filter((e) => !removing.current.has(e.id));
    return all.sort((a, b) => a.at.localeCompare(b.at));
  }, [initial, tick]);
  const refresh = () => bump((n) => n + 1);
  const [day, setDay] = useState<DayType>(suggested);
  const key = `rdh:daytype:${today}`;
  useEffect(() => {
    const saved = localStorage.getItem(key);
    if (saved === "training" || saved === "rest") setDay(saved);
  }, [key]);
  const pick = (d: DayType) => { emit("selection"); setDay(d); try { localStorage.setItem(key, d); } catch { /* fine */ } };
  // Today's "Add food" lands here with ?add=1: the sheet's already open. The address loses it, so a
  // refresh or Back doesn't open it again.
  const [open, setOpen] = useState(openAdd);
  useEffect(() => {
    if (openAdd) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [openAdd]);

  const target = targets[day];
  const eaten = eatenFrom(entries);
  const left = (list: FoodEntry[]) => bar("kcal", targetKcal(target), eatenFrom(list).kcal).text;

  const putBack = async (e: FoodEntry) => {
    const r = await (e.code && e.amount
      ? addScannedFoodAction({ id: newId(), code: e.code, amount: e.amount })
      : addFoodAction({ id: newId(), kind: e.kind === "kcal" ? "kcal" : "macros", proteinG: e.proteinG, carbsG: e.carbsG, fatG: e.fatG, kcal: e.kind === "kcal" ? e.kcal : null })).catch(() => null);
    if (r?.ok) { added.current.set(r.entry.id, r.entry); refresh(); }
    else toast({ title: "Couldn't put that back", body: r && !r.ok ? r.error : "Try again in a moment.", tone: "problem" });
  };

  const remove = async (e: FoodEntry, withToast: boolean) => {
    removing.current.add(e.id);
    refresh();
    if (withToast) {
      const after = entries.filter((x) => x.id !== e.id);
      toast({ title: "Taken off", body: `${fmt(e.kcal)} kcal. ${left(after)}.`, action: { label: "Undo", onClick: () => { emit("confirm"); void putBack(e); } } });
    }
    const r = await removeFoodAction(e.id).catch(() => ({ ok: false, error: undefined as string | undefined }));
    if (!r.ok) {
      removing.current.delete(e.id);
      refresh();
      toast({ title: "Couldn't take that off", body: r.error ?? "Try again in a moment.", tone: "problem" });
    } else {
      added.current.delete(e.id);
    }
  };

  const onAdded = (e: FoodEntry) => {
    added.current.set(e.id, e);
    refresh();
    toast({ title: "Added", body: `${fmt(e.kcal)} kcal. ${left([...entries, e])}.`, action: { label: "Undo", onClick: () => { emit("confirm"); void remove(e, false); } } });
  };

  return (
    // on a laptop the bars and the add button sit beside what's been logged (layout.css)
    <div className="fl-grid">
      <div className="fl-main">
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
      </div>

      {entries.length > 0 && (
        <div className="fl-side">
          <div className="sec-head" style={{ marginTop: 22 }}><span className="label">Logged today</span><span className="t-xs dim num">{fmt(eaten.kcal)} kcal</span></div>
          <ul className="fl-list" aria-label="Logged today">
            {entries.map((e) => (
              <li key={e.id}>
                <span className="t">{e.at || "–"}</span>
                <span className="m">{e.name ? <><b>{e.name}</b>{e.amount}{e.unit} · {macroLine(e)}</> : e.kind === "total" ? "Day's totals" : macroLine(e)}</span>
                <span className="k">{fmt(e.kcal)} kcal</span>
                <button type="button" className="fl-undo" onClick={() => { emit("confirm"); void remove(e, true); }} aria-label={`Undo ${fmt(e.kcal)} kcal${e.at ? ` from ${e.at}` : ""}`}>Undo</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AddSheet open={open} recent={recent} onClose={() => setOpen(false)} onAdded={(e) => { onAdded(e); window.setTimeout(() => setOpen(false), submit.seeMs); }} />
    </div>
  );
}

function AddSheet({ open, recent, onClose, onAdded }: { open: boolean; recent: RecentFood[]; onClose: () => void; onAdded: (e: FoodEntry) => void }) {
  const { emit } = useFeedback();
  const [mode, setModeRaw] = useState<"scan" | "macros" | "kcal">("macros");
  // the sheet opens how they last added food, so someone who scans goes straight to the camera
  useEffect(() => { try { const m = localStorage.getItem("rdh:food-mode"); if (m === "scan" || m === "kcal") setModeRaw(m); } catch { /* fine */ } }, []);
  const setMode = (m: "scan" | "macros" | "kcal") => { setModeRaw(m); try { localStorage.setItem("rdh:food-mode", m); } catch { /* fine */ } };
  const [p, setP] = useState(""), [c, setC] = useState(""), [f, setF] = useState(""), [k, setK] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const sub = useSubmitState();
  useDismiss(open, onClose);
  // the boxes empty once something's been added, never when the sheet opens (a reset that landed
  // after the first keystroke would wipe what was typed)
  const clear = () => { setP(""); setC(""); setF(""); setK(""); setErr(null); };
  // one id per thing being added: kept while the same values are retried, new once they change or it lands
  const attempt = useRef<{ key: string; id: string | null } | null>(null);

  const v = mode === "kcal" ? { kind: "kcal" as const, kcal: intOrNull(k) } : { kind: "macros" as const, proteinG: intOrNull(p), carbsG: intOrNull(c), fatG: intOrNull(f) };
  const preview = mode === "macros" ? kcalOf(Number(p) || 0, Number(c) || 0, Number(f) || 0) : Number(k) || 0;

  const add = async () => {
    if (sub.busy) return;
    const problem = entryProblems(v);
    if (problem) { emit("warning"); setErr(problem); sub.show(false); return; }
    setErr(null);
    const key = JSON.stringify(v);
    if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
    const send = { ...v, id: attempt.current.id };
    const r = await sub.run(() => addFoodAction(send).catch(() => ({ ok: false as const, error: "Couldn't add that. Try again." })));
    if (!r) return;
    if (r.ok) { attempt.current = null; clear(); onAdded(r.entry); }
    else setErr(r.error);
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" key="fl-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.sheet.in }} exit={{ opacity: 0, transition: tween.sheet.out }} onClick={onClose} />
          <motion.div className="sheet fl-sheet" key="fl-sheet" role="dialog" aria-label="Add food" initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%", transition: tween.sheet.in }} exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}>
            <div className="grab" />
            <CloseX onClose={onClose} />
            <div className="info">
              <div className="label">Add food</div>
              <RecentChips foods={recent} onAdded={onAdded} />
              <div className="seg" role="radiogroup" aria-label="What you know">
                <button type="button" role="radio" aria-checked={mode === "scan"} onClick={() => { emit("selection"); setMode("scan"); setErr(null); }}>Scan</button>
                <button type="button" role="radio" aria-checked={mode === "macros"} onClick={() => { emit("selection"); setMode("macros"); setErr(null); }}>Macros</button>
                <button type="button" role="radio" aria-checked={mode === "kcal"} onClick={() => { emit("selection"); setMode("kcal"); setErr(null); }}>Calories only</button>
              </div>
              {mode === "scan" ? <ScanFood onAdded={onAdded} onTypeInstead={() => setMode("macros")} /> : (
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
                <SubmitButton phase={sub.phase} className="btn btn-accent btn-lg btn-block" busyLabel="Adding…" doneLabel="Added">Add it</SubmitButton>
              </form>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
