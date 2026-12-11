"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { SubmitButton, useActionPhase } from "@/components/feedback/Submit";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { QuestionSections, SectionsPreview } from "@/components/coach/CoachSetup";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease, spring } from "@/lib/motion/tokens";
import {
  applyEdit, DEFAULT_EXTRA_TITLE, isEmptyTweak, mergeForm, pruneEdits, tidyTweak, tweakProblems,
  type HasSections, type QuestionEdit, type QuestionTweak,
} from "@/domain/coaching/client-questions";
import { newId, type CheckinSection, type Question } from "@/domain/coaching/plans";
import { saveTweakAction } from "@/server/actions/questions";
import "./questions.css";

const KIND_LABEL: Record<Question["kind"], string> = { number: "Number", scale: "1 to 10", choice: "Pick one", text: "Written" };

/**
 * One client's version of a form Rhys has published (their tier's check-in, or the Q&A): take
 * questions away, reword them, or add some just for them. The preview is exactly what they get.
 * Saving checks it on the server; nothing changes for them until it's saved.
 */
export function QuestionTweaks({ clientId, name, which, form, formName, initial, emptyNote }: {
  clientId: string; name: string; which: "checkin" | "intake"; form: (HasSections & { title?: string }) | null; formName: string;
  initial: QuestionTweak; emptyNote: string;
}) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [t, setT] = useState<QuestionTweak>(() => structuredClone({ ...initial, edits: initial.edits ?? {} }));
  const [saved, setSaved] = useState(() => JSON.stringify(pruneEdits(form, tidyTweak(initial))));
  const [openQ, setOpenQ] = useState<string | null>(null);
  const [wording, setWording] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const first = name.split(" ")[0] ?? name;
  const [blankId] = useState(() => newId("s"));

  const extra: CheckinSection = t.extra ?? { id: blankId, title: DEFAULT_EXTRA_TITLE, questions: [] };
  const merged = useMemo(() => (form ? mergeForm(form, t) : { sections: t.extra?.questions.length ? [t.extra] : [] }), [form, t]);
  const tidy = useMemo(() => pruneEdits(form, tidyTweak(t)), [form, t]);
  const problems = tweakProblems(form, tidy);
  const dirty = JSON.stringify(tidy) !== saved;
  const hidden = new Set(t.hidden);
  const edits = t.edits ?? {};

  const toggleHide = (id: string) => {
    emit("selection");
    setT((x) => ({ ...x, hidden: x.hidden.includes(id) ? x.hidden.filter((h) => h !== id) : [...x.hidden, id] }));
    if (wording === id) setWording(null);
  };
  const setEdit = (id: string, e: QuestionEdit | null) => setT((x) => {
    const next = { ...(x.edits ?? {}) };
    if (e) next[id] = e; else delete next[id];
    return { ...x, edits: next };
  });

  const phase = useActionPhase(pending, { error });
  const save = () => {
    if (problems.length) { emit("warning"); setError(problems[0]!); return; }
    setError(null);
    // what they had before this save, so Undo can put it back (through the same action and checks)
    const before = JSON.parse(saved) as QuestionTweak;
    const what = which === "checkin" ? "check-in" : "Q&A";
    start(async () => {
      const r = await saveTweakAction(clientId, which, tidy).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
      if (!r.ok) { setError(r.error); return; }
      setSaved(JSON.stringify(tidy));
      toast({ title: `${first}'s ${what} saved`, body: which === "checkin" ? "They get it from the next check-in they open." : "They get it next time they open your questions.", action: { label: "Undo", onClick: () => {
        emit("confirm");
        start(async () => {
          const u = await saveTweakAction(clientId, which, before).catch(() => ({ ok: false as const, error: "Couldn't put it back. Try again." }));
          if (!u.ok) { toast({ title: "Couldn't undo that", body: u.error, tone: "problem" }); return; }
          setT(structuredClone({ ...before, edits: before.edits ?? {} }));
          setSaved(JSON.stringify(before));
          toast({ title: "Put back", body: `${first}'s ${what} is as it was.` });
        });
      } } });
    });
  };

  let n = 0;
  return (
    <div className="cs qt">
      <div className="qt-edit">
        {!form ? <p className="lv-msg" style={{ marginTop: 0 }}>{emptyNote}</p> : (
          <>
            <p className="t-s muted" style={{ margin: 0 }}>From {formName}. Take a question away, or change its wording, for {first} only. Answers still line up with the original question.</p>
            {form.sections.map((s) => (
              <div key={s.id} className="qt-sec">
                <div className="label">{s.title}</div>
                <ol className="cs-qs">
                  {s.questions.map((q) => {
                    n += 1;
                    const off = hidden.has(q.id);
                    const e = edits[q.id];
                    const changed = !!tidy.edits?.[q.id];
                    const shown = applyEdit(q, e);
                    const open = wording === q.id;
                    return (
                      <li key={q.id} className={`cs-q ${open ? "open" : ""} ${off ? "qt-off" : ""}`}>
                        <div className="cs-q-row">
                          <span className="cs-n num">{n}</span>
                          <span className="qt-label">{shown.label}</span>
                          <span className="cs-tag">{KIND_LABEL[q.kind]}</span>
                          {changed && !off && <span className="cs-tag qt-changed">Changed for {first}</span>}
                          {off && <span className="cs-tag">Taken away</span>}
                          <div className="cs-acts">
                            {!off && <button onClick={() => { setWording(open ? null : q.id); emit("selection"); }} aria-expanded={open} aria-label={`Edit wording of "${shown.label}"`}>Edit wording</button>}
                            {changed && !off && <button onClick={() => { setEdit(q.id, null); emit("selection"); }} aria-label={`Back to the tier version of "${q.label}"`}>Back to the tier version</button>}
                            <button onClick={() => toggleHide(q.id)} aria-label={`${off ? "Put back" : "Hide"} "${q.label}"`}>{off ? "Put back" : "Hide"}</button>
                          </div>
                        </div>
                        <AnimatePresence initial={false}>
                          {open && !off && (
                            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: duration.instant, ease: ease.out } }} transition={spring.snap}>
                              <WordingEditor q={q} edit={e ?? {}} onChange={(ne) => setEdit(q.id, ne)} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </>
        )}

        <div className="qt-sec">
          <div className="label">Just for {first}</div>
          {extra.questions.length === 0 && <p className="t-xs dim" style={{ margin: "6px 0 0" }}>Nothing extra yet. Add a question and it goes at the end of {first}&apos;s {which === "checkin" ? "check-in" : "Q&A"}.</p>}
          <QuestionSections single start={n} sections={[extra]} openQ={openQ} setOpenQ={setOpenQ} emit={emit}
            edit={(fn) => setT((x) => ({ ...x, extra: fn([structuredClone(x.extra ?? extra)])[0] ?? null }))} />
        </div>

        <div className="lv-acts qt-go">
          <SubmitButton type="button" phase={phase} onClick={save} disabled={phase === "idle" && !dirty} busyLabel="Saving…" doneLabel="Saved">{`Save ${first}'s ${which === "checkin" ? "check-in" : "Q&A"}`}</SubmitButton>
          {!dirty && !isEmptyTweak(tidy) && <span className="t-xs dim">Saved. {first} gets this version.</span>}
          {!dirty && isEmptyTweak(tidy) && form && <span className="t-xs dim">{first} gets the same as everyone on {formName}.</span>}
          {error && <span className="lv-msg err" role="alert">{error}</span>}
        </div>
      </div>

      <aside className="qt-preview" aria-label={`What ${first} sees`}>
        <div className="label" style={{ marginBottom: 10 }}>What {first} sees</div>
        <div className="cs-phone">
          <div className="ci cs-ci">
            <div className="cs-ci-top"><div className="d-s">{form?.title || (which === "checkin" ? "Check-in" : "Q&A")}</div></div>
            <SectionsPreview key={JSON.stringify(merged.sections.map((s) => s.questions.map((q) => q.id)))} sections={merged.sections} idPrefix={`pv-${which}-`} />
          </div>
        </div>
        <p className="t-xs dim" style={{ marginTop: 10 }}>{dirty ? "Not saved yet." : "Tap around. Nothing is saved from here."}</p>
      </aside>
    </div>
  );
}

/** The words on one of Rhys's questions, for one client. The kind of answer can't change. */
function WordingEditor({ q, edit, onChange }: { q: Question; edit: QuestionEdit; onChange: (e: QuestionEdit) => void }) {
  const cur = applyEdit(q, edit);
  const set = (patch: QuestionEdit) => onChange({ ...edit, ...patch });
  return (
    <div className="cs-qe">
      <label className="cs-field wide"><span>Question</span><input autoFocus value={cur.label} onChange={(e) => set({ label: e.target.value })} /></label>
      {q.kind === "number" && <label className="cs-field"><span>Unit</span><input value={cur.unit ?? ""} onChange={(e) => set({ unit: e.target.value })} /></label>}
      {q.kind === "scale" && (
        <div className="cs-row2">
          <label className="cs-field"><span>Word under 1</span><input value={cur.low ?? ""} onChange={(e) => set({ low: e.target.value })} /></label>
          <label className="cs-field"><span>Word under 10</span><input value={cur.high ?? ""} onChange={(e) => set({ high: e.target.value })} /></label>
        </div>
      )}
      {q.kind === "choice" && (
        <div className="cs-field wide"><span>Answers they pick from</span>
          <div className="cs-opts">
            {(cur.options ?? []).map((o, i) => (
              <div key={i} className="cs-opt">
                <input value={o} aria-label={`Answer ${i + 1}`} onChange={(e) => set({ options: (cur.options ?? []).map((x, j) => (j === i ? e.target.value : x)) })} />
                <button onClick={() => set({ options: (cur.options ?? []).filter((_, j) => j !== i) })} aria-label={`Remove answer ${i + 1}`} disabled={(cur.options ?? []).length <= 2}>✕</button>
              </div>
            ))}
            <button className="cs-link" onClick={() => set({ options: [...(cur.options ?? []), ""] })} disabled={(cur.options ?? []).length >= 8}>+ Add an answer</button>
          </div>
        </div>
      )}
      {q.kind === "text" && <label className="cs-field wide"><span>Greyed-out example in the box</span><input value={cur.placeholder ?? ""} onChange={(e) => set({ placeholder: e.target.value })} /></label>}
      <label className="cs-field wide"><span>Small print under it (optional)</span><input value={cur.help ?? ""} onChange={(e) => set({ help: e.target.value })} /></label>
      <p className="t-xs dim" style={{ margin: 0, gridColumn: "1 / -1" }}>The kind of answer stays as it is on the tier, so this answer still sits next to everyone else&apos;s.</p>
    </div>
  );
}
