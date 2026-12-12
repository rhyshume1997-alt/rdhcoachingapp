"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QuestionField } from "@/components/checkin/QuestionField";
import { DrawnCheck } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { answeredCount, cleanDaily, type DailyAnswers } from "@/domain/coaching/daily-questions";
import type { Question } from "@/domain/coaching/plans";
import type { CheckinAnswer } from "@/lib/offline/db";
import "@/components/client/checkin.css";
import "./daily.css";

type Day = "today" | "yesterday";
type Raw = Record<string, CheckinAnswer>;
export type SaveDaily = (day: string, answers: Raw) => Promise<{ ok: boolean; error?: string }>;

/**
 * Rhys's daily questions on Today. It saves as they answer (a moment after they stop typing), and
 * everything is optional: no "must answer", no points, no streak, nothing to keep up. Once a day's
 * all answered it folds down to one quiet line. Yesterday can be filled in too, for the morning after.
 * Shared by the live Today and the demo; the screen it sits on passes in where answers go.
 */
export function DailyQuestionsCard({ questions, today, yesterday, initial, save, note }: {
  questions: Question[];
  today: string;
  yesterday: string;
  initial: { today: DailyAnswers; yesterday: DailyAnswers };
  save: SaveDaily;
  /** a line under the questions, e.g. the demo saying it's only on this phone */
  note?: string;
}) {
  const { emit } = useFeedback();
  const toast = useToast();
  const body = { questions };
  const [day, setDay] = useState<Day>("today");
  const [answers, setAnswers] = useState<Record<Day, Raw>>(() => ({ today: { ...initial.today }, yesterday: { ...initial.yesterday } }));
  const [open, setOpen] = useState<Record<Day, boolean>>(() => ({
    today: answeredCount(body, initial.today) < questions.length,
    yesterday: answeredCount(body, initial.yesterday) < questions.length,
  }));
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const latest = useRef(answers);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Day | null>(null);
  // the "all answered" note goes once per day, the first time it's true
  const told = useRef<Record<Day, boolean>>({ today: !open.today, yesterday: !open.yesterday });

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const d = pending.current;
    if (!d) return;
    pending.current = null;
    const sent = latest.current[d];
    const r = await save(d === "today" ? today : yesterday, sent).catch(() => ({ ok: false as const, error: undefined }));
    if (!r.ok) { setStatus("error"); return; }
    setStatus("saved");
    const b = { questions };
    const full = answeredCount(b, cleanDaily(b, sent)) === questions.length;
    if (full && !told.current[d]) {
      told.current[d] = true;
      toast({ title: d === "today" ? "Today's answers saved" : "Yesterday's answers saved", body: "Rhys can see them. You can change them until the end of the next day." });
    }
  }, [save, today, yesterday, questions, toast]);

  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && timer.current) void flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flush]);

  const answer = (q: Question, v: CheckinAnswer) => {
    if (pending.current && pending.current !== day) void flush();
    setAnswers((a) => { const next = { ...a, [day]: { ...a[day], [q.id]: v } }; latest.current = next; return next; });
    pending.current = day;
    setStatus("saving");
    if (timer.current) clearTimeout(timer.current);
    // a tap saves straight away; typing waits until they stop
    const typed = q.kind === "text" || q.kind === "number";
    timer.current = setTimeout(() => void flush(), typed ? 800 : 150);
  };

  const switchDay = (d: Day) => {
    if (d === day) return;
    emit("selection");
    if (timer.current) void flush();
    setDay(d);
    setStatus("idle");
  };

  const cur = answers[day];
  const done = answeredCount(body, cleanDaily(body, cur));
  const all = done === questions.length;
  const isOpen = open[day];

  return (
    <section className="section dq" aria-label="Daily questions" data-tour="daily">
      <div className="dq-head">
        <span className="label">Rhys&apos;s daily questions</span>
        <div className="seg dq-days" role="radiogroup" aria-label="Which day">
          {(["today", "yesterday"] as Day[]).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={day === d} onClick={() => switchDay(d)}>{d === "today" ? "Today" : "Yesterday"}</button>
          ))}
        </div>
      </div>

      {!isOpen && all ? (
        <div className="dq-done">
          <span className="dq-tick" aria-hidden><DrawnCheck done size={16} stroke={3} /></span>
          <span className="dq-done-t">{day === "today" ? "Answered for today." : "Answered for yesterday."} Rhys can see them.</span>
          <button type="button" className="dq-link" onClick={() => { emit("selection"); setOpen((o) => ({ ...o, [day]: true })); }}>Change</button>
        </div>
      ) : (
        <>
          <p className="t-xs muted dq-intro">All optional. Skip anything that doesn&apos;t apply.</p>
          <div className="dq-qs">
            {questions.map((q) => (
              <QuestionField key={`${day}-${q.id}`} idPrefix={`dq-${day}-`} q={{ ...q, required: false }} value={cur[q.id]} onChange={(v) => answer(q, v)} onTap={() => emit("selection")} />
            ))}
          </div>
          <div className="dq-foot" aria-live="polite">
            <span className={`t-xs ${status === "error" ? "dq-err" : "dim"}`}>
              {status === "saving" ? "Saving…" : status === "error" ? "Couldn't save. Check your signal and try again." : status === "saved" ? (all ? "All saved. That's it for the day." : "Saved.") : done ? `${done} of ${questions.length} answered` : "Saves as you go"}
            </span>
            {all && <button type="button" className="dq-link" onClick={() => { emit("selection"); void flush(); setOpen((o) => ({ ...o, [day]: false })); }}>Fold away</button>}
          </div>
          {note && <p className="t-xs dim dq-note">{note}</p>}
        </>
      )}
    </section>
  );
}
