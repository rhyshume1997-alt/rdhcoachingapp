"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FoodBars } from "@/components/client/FoodBars";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { submit, tween } from "@/lib/motion/tokens";
import { bar, canSwitchDay, eatenFrom, entryProblems, kcalOf, targetKcal, type DayType, type FoodEntry, type Targets } from "@/domain/nutrition/food-left";
import { familiarChoices } from "@/domain/nutrition/familiar";
import { addSavedMealAction, addFoodAction, addSourcedFoodAction, copyYesterdayAction, removeFoodAction, removeFoodEntriesAction, saveMealAction } from "@/server/actions/client";
import { ScanFood } from "./ScanFood";
import { FoodSearch } from "./FoodSearch";
import { RecentChips, SavedMealChips } from "./RecentFoods";
import type { RecentFood } from "@/domain/nutrition/recent-foods";
import type { PickFood } from "@/domain/nutrition/food-search";
import { isSourced, itemLabel, MAX_ITEMS, MAX_NAME, type SavedMeal } from "@/domain/nutrition/saved-meals";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import "@/components/client/workout.css";

const fmt = (n: number) => n.toLocaleString("en-GB");
const NO_FOODS: PickFood[] = [];
const NO_MEALS: SavedMeal[] = [];
/** An id made on the phone, so a send that's retried after a lost reply is still one entry (the server dedupes on it) */
const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);
const intOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const macroLine = (e: FoodEntry) => (e.kind === "kcal" ? "Calories only" : [e.proteinG ? `${e.proteinG}g P` : null, e.carbsG ? `${e.carbsG}g C` : null, e.fatG ? `${e.fatG}g F` : null].filter(Boolean).join(" · ") || "–");

/**
 * The Food tab's top half: today's bars draining as the client adds what they've eaten, the
 * entries with undo, and the day type (training or rest) with a switch when Rhys set both.
 * Every add and undo buzzes in the tap; nothing here ever praises eating less.
 */
export function LiveFoodLog({ complete = false, today, entries: initial, targets, dayType: suggested, recent = [], openAdd = false, past = NO_FOODS, cofid = NO_FOODS, meals: savedMeals = NO_MEALS, yesterday = 0 }: {
  complete?: boolean; today: string; entries: FoodEntry[]; targets: Targets; dayType: DayType; recent?: RecentFood[]; openAdd?: boolean;
  /** their own named foods from the last 90 days, and every UK CoFID food: searched on the phone */
  past?: PickFood[]; cofid?: PickFood[];
  meals?: SavedMeal[];
  /** how many things they logged yesterday, for Copy yesterday */
  yesterday?: number;
}) {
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
  const left = (list: FoodEntry[]) => {
    const total = eatenFrom(list);
    const calories = bar("kcal", targetKcal(target), total.kcal).text;
    if (list.some(e => e.proteinG == null || e.carbsG == null || e.fatG == null)) return calories;
    return [calories, bar("protein", target.proteinG, total.proteinG).text,
      bar("carbs", target.carbsG, total.carbsG).text, bar("fat", target.fatG, total.fatG).text].join(" · ");
  };

  // one id per Undo, so a double tap (or a retry after a lost reply) puts it back once
  const putting = useRef(new Map<string, string | null>());
  const putBack = async (e: FoodEntry) => {
    if (putting.current.has(e.id)) return;
    const id = newId();
    putting.current.set(e.id, id);
    const r = await (e.code && e.amount
      ? addSourcedFoodAction({ id, source: e.source ?? "off", ref: e.code, amount: e.amount })
      : addFoodAction({ id, kind: e.kind === "kcal" ? "kcal" : "macros", proteinG: e.proteinG, carbsG: e.carbsG, fatG: e.fatG, kcal: e.kind === "kcal" ? e.kcal : null })).catch(() => null);
    putting.current.delete(e.id);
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
    // already gone (a second tap, or the first one's reply got lost) is what they wanted
    if (!r.ok && r.error !== "That entry's gone.") {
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

  // several at once (Copy yesterday, a saved meal): one toast, and Undo takes them all back off
  const removeMany = async (list: FoodEntry[], undone?: () => void) => {
    for (const e of list) removing.current.add(e.id);
    refresh();
    const r = await removeFoodEntriesAction(list.map((e) => e.id)).catch(() => ({ ok: false, removed: 0 }));
    if (!r.ok) {
      for (const e of list) removing.current.delete(e.id);
      refresh();
      toast({ title: "Couldn't take those off", body: "Try again in a moment.", tone: "problem" });
    } else {
      for (const e of list) added.current.delete(e.id);
      undone?.();
    }
  };
  const onAddedMany = (list: FoodEntry[], skipped: number, what: string, undone?: () => void) => {
    for (const e of list) added.current.set(e.id, e);
    refresh();
    const kcal = list.reduce((a, e) => a + e.kcal, 0);
    const not = skipped ? ` ${skipped === 1 ? "1 thing" : `${skipped} things`} couldn't be added.` : "";
    toast({ title: `${what} added`, body: `${list.length === 1 ? "1 thing" : `${list.length} things`}, ${fmt(kcal)} kcal. ${left([...entries, ...list])}.${not}`, action: { label: "Undo", onClick: () => { emit("confirm"); void removeMany(list, undone); } } });
  };

  // Copy yesterday: one tap, one server call. The id makes a retried tap the same copy.
  const [copied, setCopied] = useState(false);
  const copyBatch = useRef<string | null>(null);
  const copySub = useSubmitState();
  const copyYesterday = async () => {
    if (copySub.busy) return;
    copyBatch.current ??= newId();
    const r = await copySub.run(() => copyYesterdayAction(copyBatch.current ?? "").catch(() => ({ ok: false as const, error: "Couldn't copy yesterday. Try again." })));
    if (!r) return;
    if (r.ok) { copyBatch.current = null; setCopied(true); onAddedMany(r.entries, r.skipped, "Yesterday's food", () => setCopied(false)); }
    else toast({ title: "Couldn't copy yesterday", body: r.error, tone: "problem" });
  };

  const [meals, setMeals] = useState(savedMeals);
  useEffect(() => setMeals(savedMeals), [savedMeals]);
  const [saving, setSaving] = useState(false);
  const [dismissed, dismiss] = useState(false);
  const [index, choose] = useState(0);
  const [logging, setLogging] = useState(false);
  const attempts = useRef(new Map<string,string>());
  const ideas = useMemo(() => complete || dismissed ? [] : familiarChoices(target, entries, meals, past, cofid),
    [complete, dismissed, target, entries, meals, past, cofid]);
  const idea = ideas[index % (ideas.length || 1)];
  const logIdea = async () => {
    if (!idea || logging) return;
    const id = attempts.current.get(idea.key) ?? newId();
    if (!id) { setOpen(true); return; }
    attempts.current.set(idea.key, id);
    setLogging(true);
    try {
      if ("meal" in idea) {
        const r = await addSavedMealAction(idea.meal.id, id);
        if (!r.ok) { toast({ title:"Couldn’t log this meal", body:r.error, tone:"problem" }); return; }
        onAddedMany(r.entries, r.skipped, idea.name, () => dismiss(false));
      } else {
        const r = await addSourcedFoodAction({id, source:idea.food.source, ref:idea.food.ref, amount:idea.amount});
        if (!r.ok) { toast({ title:"Couldn’t log this food", body:r.error, tone:"problem" }); return; }
        onAdded(r.entry);
      }
      attempts.current.delete(idea.key);
      dismiss(true);
    } catch { toast({ title:"Couldn’t confirm that entry", body:"Check your log before trying again.", tone:"problem" }); }
    finally { setLogging(false); }
  };
  const canSave = entries.some((e) => e.id !== "legacy");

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
      <FoodBars target={target} eaten={eaten}
        only={entries.some(e => e.proteinG == null || e.carbsG == null || e.fatG == null) ? ["kcal"] : undefined} />
      {entries.some(e => e.proteinG == null || e.carbsG == null || e.fatG == null) &&
        <p className="t-s muted">Some entries are missing macros, so only calories are shown.</p>}
      <Pressable className="btn btn-accent btn-lg btn-block fl-add" feedback="selection" onClick={() => setOpen(true)}>Add food</Pressable>
      {idea && <section className="familiar" aria-label="From your history">
        <div className="familiar-head"><span className="label">Fits what’s left</span>
          <button type="button" disabled={logging} onClick={() => dismiss(true)}>Dismiss</button></div>
        <div aria-live="polite">
          <h3>{idea.name}</h3>
          <p className="t-s muted">{"meal" in idea ? idea.meal.items.every(isSourced) ? idea.meal.items.map(itemLabel).join(" · ") : "Your saved meal" : `${idea.amount}${idea.food.unit} · Your previous portion`}</p>
          <p className="num">{idea.kcal} kcal · {idea.macros.proteinG}g protein · {idea.macros.carbsG}g carbs · {idea.macros.fatG}g fat</p>
        </div>
        <div className="familiar-actions">
          <Pressable className="btn btn-line" disabled={logging} feedback="confirm" onClick={() => void logIdea()}>{logging ? "Logging…" : "Log this"}</Pressable>
          {ideas.length > 1 && <button type="button" disabled={logging} onClick={() => {emit("selection"); choose(n => n + 1);}}>Another option</button>}
        </div>
      </section>}
      {yesterday > 0 && !copied && (
        <SubmitButton phase={copySub.phase} type="button" haptic="confirm" className="btn btn-lg btn-block fl-copy-y" busyLabel="Copying…" doneLabel="Copied" onClick={() => void copyYesterday()}>
          Copy yesterday <span className="dim num">· {yesterday === 1 ? "1 thing" : `${yesterday} things`}</span>
        </SubmitButton>
      )}
      </div>

      {entries.length > 0 && (
        <div className="fl-side">
          <div className="sec-head" style={{ marginTop: 22 }}><span className="label">Logged today</span><span className="t-xs dim num">{fmt(eaten.kcal)} kcal</span></div>
          {saving ? (
            <SaveMeal entries={entries.filter((e) => e.id !== "legacy")} onCancel={() => setSaving(false)} onSaved={(m) => { setSaving(false); setMeals((ms) => [...ms.filter((x) => x.id !== m.id), m]); toast({ title: "Meal saved", body: `${m.name} is in Add food now. One tap adds it.` }); }} />
          ) : canSave && (
            <button type="button" className="fl-save" onClick={() => { emit("selection"); setSaving(true); }}>Save these as a meal</button>
          )}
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

      <AddSheet open={open} recent={recent} past={past} cofid={cofid} meals={meals} onClose={() => setOpen(false)}
        onAdded={(e) => { onAdded(e); window.setTimeout(() => setOpen(false), submit.seeMs); }}
        onAddedMany={(list, skipped, name) => { onAddedMany(list, skipped, name); window.setTimeout(() => setOpen(false), submit.seeMs); }}
        onMealRemoved={(id) => setMeals((ms) => ms.filter((m) => m.id !== id))} />
    </div>
  );
}

type Mode = "search" | "scan" | "macros" | "kcal";
const MODES: { m: Mode; label: string }[] = [{ m: "search", label: "Search" }, { m: "scan", label: "Scan" }, { m: "macros", label: "Macros" }, { m: "kcal", label: "Calories only" }];

function AddSheet({ open, recent, past, cofid, meals, onClose, onAdded, onAddedMany, onMealRemoved }: {
  open: boolean; recent: RecentFood[]; past: PickFood[]; cofid: PickFood[]; meals: SavedMeal[]; onClose: () => void;
  onAdded: (e: FoodEntry) => void; onAddedMany: (list: FoodEntry[], skipped: number, name: string) => void; onMealRemoved: (id: string) => void;
}) {
  const { emit } = useFeedback();
  const [mode, setModeRaw] = useState<Mode>("search");
  // the sheet opens how they last typed food in. Scan is never remembered: opening on it starts the
  // camera and, on an iPhone, loads and runs a barcode reader on the main thread, which froze the
  // screen the moment "Add food" was tapped. The camera only starts when they tap Scan.
  useEffect(() => { try { const m = localStorage.getItem("rdh:food-mode"); if (m === "kcal" || m === "macros" || m === "search") setModeRaw(m); } catch { /* fine */ } }, []);
  const setMode = (m: Mode) => { setModeRaw(m); try { localStorage.setItem("rdh:food-mode", m === "scan" ? "search" : m); } catch { /* fine */ } };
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
              <SavedMealChips meals={meals} onAdded={onAddedMany} onRemoved={onMealRemoved} />
              <RecentChips foods={recent} onAdded={onAdded} />
              <div className="seg" role="radiogroup" aria-label="What you know">
                {MODES.map(({ m, label }) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { emit("selection"); setMode(m); setErr(null); }}>{label}</button>
                ))}
              </div>
              {mode === "search" ? <FoodSearch past={past} cofid={cofid} onAdded={onAdded} />
                : mode === "scan" ? <ScanFood onAdded={onAdded} onTypeInstead={() => setMode("macros")} /> : (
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

/** "Save these as a meal": everything logged today is ticked; untick what isn't part of it, name it, save. */
function SaveMeal({ entries, onCancel, onSaved }: { entries: FoodEntry[]; onCancel: () => void; onSaved: (m: SavedMeal) => void }) {
  const { emit } = useFeedback();
  const [name, setName] = useState("");
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [err, setErr] = useState<string | null>(null);
  const sub = useSubmitState();
  const id = useRef(newId());
  const picked = entries.filter((e) => !off.has(e.id));

  const save = async () => {
    if (sub.busy) return;
    const problem = name.trim() === "" ? "Give it a name." : picked.length === 0 ? "Tick at least one thing to save." : picked.length > MAX_ITEMS ? `A meal can have up to ${MAX_ITEMS} things in it.` : null;
    if (problem) { emit("warning"); setErr(problem); sub.show(false); return; }
    setErr(null);
    const r = await sub.run(() => saveMealAction({ id: id.current ?? "", name, entryIds: picked.map((e) => e.id) }).catch(() => ({ ok: false as const, error: "Couldn't save that. Try again." })));
    if (!r) return;
    if (r.ok) onSaved(r.meal);
    else { emit("warning"); setErr(r.error); }
  };

  return (
    <form className="fl-savemeal" aria-label="Save these as a meal" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label className="st-field"><span>Name it</span><input name="meal-name" maxLength={MAX_NAME} autoComplete="off" placeholder="Breakfast" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      <ul className="fl-pick" aria-label="What's in it">
        {entries.map((e) => (
          <li key={e.id}>
            <label>
              <input type="checkbox" checked={!off.has(e.id)} onChange={() => { emit("selection"); setOff((s) => { const n = new Set(s); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; }); }} />
              <span>{e.name ? `${e.name} ${e.amount}${e.unit}` : e.kind === "total" ? "Day's totals" : macroLine(e)}</span>
              <span className="num dim">{fmt(e.kcal)} kcal</span>
            </label>
          </li>
        ))}
      </ul>
      {err && <p className="lv-err" role="alert">{err}</p>}
      <div className="fl-save-acts">
        <SubmitButton phase={sub.phase} className="btn btn-accent btn-lg" busyLabel="Saving…" doneLabel="Saved">Save meal</SubmitButton>
        <button type="button" className="btn btn-lg" onClick={() => { emit("selection"); onCancel(); }}>Cancel</button>
      </div>
    </form>
  );
}
