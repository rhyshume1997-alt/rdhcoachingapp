"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { SubmitButton, useActionPhase } from "@/components/feedback/Submit";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { HabitsEditor, HabitsPreview } from "@/components/coach/CoachSetup";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease, spring } from "@/lib/motion/tokens";
import {
  applyHabitEdit, habitTweakProblems, isEmptyHabitTweak, mergeHabits, pruneHabitEdits, tidyHabitTweak,
  type HabitEdit, type HabitTweak,
} from "@/domain/coaching/client-habits";
import { daysLabel, MAX_HABITS, type HabitDef } from "@/domain/coaching/plans";
import { saveHabitTweakAction } from "@/server/actions/questions";
import "./questions.css";

/**
 * One client's habits: hide some of their tier's, change the wording or target of others, or add
 * some just for them. The preview is the list they get. Old ticks stay with the habit they were for.
 */
export function HabitTweaks({ clientId, name, tierName, list, initial }: {
  clientId: string; name: string; tierName: string | null; list: HabitDef[] | null; initial: HabitTweak;
}) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [t, setT] = useState<HabitTweak>(() => structuredClone(initial));
  const [saved, setSaved] = useState(() => JSON.stringify(pruneHabitEdits(list, tidyHabitTweak(initial))));
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const first = name.split(" ")[0] ?? name;

  const merged = useMemo(() => mergeHabits(list ?? [], t), [list, t]);
  const tidy = useMemo(() => pruneHabitEdits(list, tidyHabitTweak(t)), [list, t]);
  const problems = habitTweakProblems(list, tidy);
  const dirty = JSON.stringify(tidy) !== saved;
  const hidden = new Set(t.hidden);
  const shownTier = (list ?? []).filter((h) => !hidden.has(h.id)).length;

  const toggleHide = (id: string) => {
    emit("selection");
    setT((x) => ({ ...x, hidden: x.hidden.includes(id) ? x.hidden.filter((h) => h !== id) : [...x.hidden, id] }));
    if (open === id) setOpen(null);
  };
  const setEdit = (id: string, e: HabitEdit | null) => setT((x) => {
    const next = { ...x.edits };
    if (e) next[id] = e; else delete next[id];
    return { ...x, edits: next };
  });

  const phase = useActionPhase(pending, { error });
  const save = () => {
    if (problems.length) { emit("warning"); setError(problems[0]!); return; }
    setError(null);
    // what they had before this save, so Undo can put it back (through the same action and checks)
    const before = JSON.parse(saved) as HabitTweak;
    start(async () => {
      const r = await saveHabitTweakAction(clientId, tidy).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
      if (!r.ok) { setError(r.error); return; }
      setSaved(JSON.stringify(tidy));
      toast({ title: `${first}'s habits saved`, body: "They see the new list next time they open Today. Ticks already made stay.", action: { label: "Undo", onClick: () => {
        emit("confirm");
        start(async () => {
          const u = await saveHabitTweakAction(clientId, before).catch(() => ({ ok: false as const, error: "Couldn't put it back. Try again." }));
          if (!u.ok) { toast({ title: "Couldn't undo that", body: u.error, tone: "problem" }); return; }
          setT(structuredClone({ ...before, edits: before.edits ?? {} }));
          setSaved(JSON.stringify(before));
          toast({ title: "Put back", body: `${first}'s habits are as they were.` });
        });
      } } });
    });
  };

  if (!list) {
    return (
      <div className="lv-card">
        <p className="lv-msg" style={{ margin: 0 }}>
          {tierName ? `${tierName} has no habits published yet. Publish them in Questions & habits, then you can change them for ${first}.` : `${first} isn't on a tier yet, so there are no habits to change. Pick a tier in Settings first.`}
        </p>
      </div>
    );
  }

  return (
    <div className="cs qt">
      <div className="qt-edit">
        <p className="t-s muted" style={{ margin: 0 }}>From {tierName}&apos;s habits. Hide one, or change its wording or target, for {first} only. Old ticks stay with the habit they were for.</p>
        <div className="qt-sec">
          <div className="label">{tierName}</div>
          <ol className="cs-qs">
            {list.map((h, i) => {
              const off = hidden.has(h.id);
              const e = t.edits[h.id];
              const changed = !!tidy.edits[h.id];
              const shown = applyHabitEdit(h, e);
              const isOpen = open === h.id;
              return (
                <li key={h.id} className={`cs-q ${isOpen ? "open" : ""} ${off ? "qt-off" : ""}`}>
                  <div className="cs-q-row">
                    <span className="cs-n num">{i + 1}</span>
                    <span className="qt-label">{shown.label}{shown.kind === "target" && <span className="dim" style={{ fontWeight: 400 }}> · {shown.target?.toLocaleString("en-GB")} {shown.unit}</span>}{shown.kind === "log" && <span className="dim" style={{ fontWeight: 400 }}> · write {shown.unit}</span>}</span>
                    <span className="cs-tag">{h.days.length ? daysLabel(h.days) : "Every day"}</span>
                    {changed && !off && <span className="cs-tag qt-changed">Changed for {first}</span>}
                    {off && <span className="cs-tag">Hidden</span>}
                    <div className="cs-acts">
                      {!off && <button onClick={() => { setOpen(isOpen ? null : h.id); emit("selection"); }} aria-expanded={isOpen} aria-label={`Change "${shown.label}"`}>Change</button>}
                      {changed && !off && <button onClick={() => { setEdit(h.id, null); emit("selection"); }} aria-label={`Back to the tier version of "${h.label}"`}>Back to the tier version</button>}
                      <button onClick={() => toggleHide(h.id)} aria-label={`${off ? "Put back" : "Hide"} "${h.label}"`}>{off ? "Put back" : "Hide"}</button>
                    </div>
                  </div>
                  <AnimatePresence initial={false}>
                    {isOpen && !off && (
                      <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: duration.instant, ease: ease.out } }} transition={spring.snap}>
                        <HabitEditFields h={h} edit={e ?? {}} onChange={(ne) => setEdit(h.id, ne)} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="qt-sec">
          <div className="label">Just for {first}</div>
          <HabitsEditor hs={t.extra} start={list.length} max={Math.max(0, MAX_HABITS - shownTier)} emit={emit}
            intro={t.extra.length === 0 ? <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>Nothing extra yet. Add a habit and it goes after the tier&apos;s on {first}&apos;s Today.</p> : <span />}
            edit={(fn) => setT((x) => ({ ...x, extra: fn(structuredClone(x.extra)) }))} />
        </div>

        <div className="lv-acts qt-go">
          <SubmitButton type="button" phase={phase} onClick={save} disabled={phase === "idle" && !dirty} busyLabel="Saving…" doneLabel="Saved">{`Save ${first}'s habits`}</SubmitButton>
          {!dirty && !isEmptyHabitTweak(tidy) && <span className="t-xs dim">Saved. {first} gets this list.</span>}
          {!dirty && isEmptyHabitTweak(tidy) && <span className="t-xs dim">{first} gets the same as everyone on {tierName}.</span>}
          {error && <span className="lv-msg err" role="alert">{error}</span>}
        </div>
      </div>

      <aside className="qt-preview" aria-label={`${first}'s habits`}>
        <div className="label" style={{ marginBottom: 10 }}>What {first} sees</div>
        <div className="cs-phone"><HabitsPreview hs={merged} /></div>
        <p className="t-xs dim" style={{ marginTop: 10 }}>{dirty ? "Not saved yet." : "Tap around. Nothing is saved from here."}</p>
      </aside>
    </div>
  );
}

/** The words and target on one of the tier's habits, for one client. How it's tracked can't change. */
function HabitEditFields({ h, edit, onChange }: { h: HabitDef; edit: HabitEdit; onChange: (e: HabitEdit) => void }) {
  const cur = applyHabitEdit(h, edit);
  const set = (patch: HabitEdit) => onChange({ ...edit, ...patch });
  return (
    <div className="cs-qe">
      <label className="cs-field wide"><span>Habit</span><input autoFocus value={cur.label} onChange={(e) => set({ label: e.target.value })} /></label>
      {h.kind === "target" && (
        <div className="cs-row2">
          <label className="cs-field"><span>Target</span><input type="number" min={0} step="any" value={cur.target ?? 0} onChange={(e) => set({ target: Number(e.target.value) })} /></label>
          <label className="cs-field"><span>Unit</span><input value={cur.unit ?? ""} onChange={(e) => set({ unit: e.target.value })} /></label>
        </div>
      )}
      {h.kind === "log" && (
        <label className="cs-field"><span>Unit</span><input value={cur.unit ?? ""} onChange={(e) => set({ unit: e.target.value })} /></label>
      )}
      <label className="cs-field wide"><span>Detail (optional)</span><input value={cur.detail ?? ""} onChange={(e) => set({ detail: e.target.value })} /></label>
      <p className="t-xs dim" style={{ margin: 0, gridColumn: "1 / -1" }}>Tick or number stays as it is on the tier, and so do the days.</p>
    </div>
  );
}
