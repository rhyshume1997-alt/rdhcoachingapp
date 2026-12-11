"use client";

import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { motion } from "motion/react";
import Link from "next/link";
import { BackLink } from "@/components/ui/BackLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { I } from "@/components/client/icons";
import "@/components/client/checkin.css";
import { QuestionField } from "@/components/checkin/QuestionField";
import { DrawnCheck, Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import type { CheckinAnswer } from "@/lib/offline/db";
import { allQuestions, fitAnswer, missingAnswers, type IntakeBody } from "@/domain/coaching/client-questions";
import { saveMyIntakeAction } from "@/server/actions/questions";
import "./questions.css";

/**
 * The client answers Rhys's Initial Q&A. It saves to the server a moment after they stop typing,
 * so they can leave and come back. Sending needs the starred ones; Rhys hears that it's in.
 */
export function IntakeForm({ form, initial, sentBefore }: { form: IntakeBody; initial: Record<string, CheckinAnswer>; sentBefore: boolean }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [answers, setAnswers] = useState<Record<string, CheckinAnswer>>(initial);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [showMissing, setShowMissing] = useState(false);
  const sub = useSubmitState();
  const sending = sub.busy;
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(answers);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const r = await saveMyIntakeAction(latest.current, false);
    setSaved(r.ok ? "saved" : "error");
  }, []);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && timer.current) void flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flush]);

  const answer = (id: string, v: CheckinAnswer) => {
    setAnswers((a) => { const next = { ...a, [id]: v }; latest.current = next; return next; });
    setSaved("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  };

  const questions = allQuestions(form);
  const missing = missingAnswers(form, answers).map((q) => q.id);
  const answered = questions.filter((q) => fitAnswer(q, answers[q.id]) !== undefined).length;

  const send = async () => {
    if (missing.length) {
      setShowMissing(true);
      emit("warning");
      document.getElementById(`q-${missing[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    emit("success"); // inside the tap, before awaits
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setError(null);
    const r = await sub.run(() => saveMyIntakeAction(latest.current, true).catch(() => ({ ok: false as const, error: "That didn't go. Your answers are still here; try again." })));
    if (!r) return;
    if (!r.ok) { setError(r.error); return; }
    // the green "Sent" shows for a moment before the thank-you screen
    await new Promise((res) => window.setTimeout(res, submitTok.seeMs));
    setSent(true);
    window.scrollTo({ top: 0 });
    toast({ title: "Sent to Rhys", body: "Rhys reads these before your first check-in." });
  };

  if (sent) {
    return (
      <ClientShell active="today" hideTabs live>
        <div className="ci ci-done">
          <motion.div className="ci-stamp" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring.snap}>
            <DrawnCheck done size={40} stroke={3.2} />
          </motion.div>
          <h1 className="d-xl" style={{ margin: "22px 0 10px" }}>Sent to Rhys</h1>
          <p className="t-s muted" style={{ margin: 0 }}>Thanks. Rhys will go through them. Nothing you wrote goes in a notification.</p>
          <Link href="/app" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none", marginTop: 22 }}>Back to today</Link>
        </div>
      </ClientShell>
    );
  }

  return (
    <ClientShell active="today" hideTabs live>
      <div className="ci">
        <header className="ci-top">
          <Link href="/app" className="icon-btn" data-back="" aria-label="Back to today (your answers are saved)"><I.close /></Link>
          <div className="ci-tt">
            <div className="d-s">{form.title}</div>
            <div className="t-xs muted">{saved === "saving" ? "Saving…" : saved === "error" ? "Couldn't save. Check your signal." : saved === "saved" ? "Saved. Come back to it any time." : sentBefore ? "Rhys has asked again. Your last answers are filled in." : "Saves as you go"}</div>
          </div>
          <div className="ci-count num" aria-label={`${answered} of ${questions.length} answered`}>{answered}/{questions.length}</div>
        </header>
        <div className="ci-prog"><motion.div animate={{ scaleX: questions.length ? answered / questions.length : 0 }} transition={spring.settle} /></div>
        {form.intro && <section className="ci-sec"><p className="iq-intro">{form.intro}</p></section>}
        {form.sections.map((sec) => (
          <section key={sec.id} className="ci-sec">
            <h2 className="ci-h">{sec.title}</h2>
            {sec.intro && <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>{sec.intro}</p>}
            {sec.questions.map((q) => (
              <QuestionField key={q.id} q={q} value={answers[q.id] ?? undefined} onChange={(v) => answer(q.id, v)} onTap={() => emit("selection")} missing={showMissing && missing.includes(q.id)} />
            ))}
          </section>
        ))}
        {error && <p className="t-xs" role="alert" style={{ color: "var(--attention)", padding: "0 20px" }}>{error}</p>}
      </div>
      <div className="ci-go">
        <div className="t-xs muted" style={{ flex: 1 }}>{missing.length ? <>{missing.length} required left</> : <>Ready to send</>}</div>
        <SubmitButton type="button" className="btn btn-accent btn-lg" phase={sub.phase} haptic={null} onClick={() => void send()} style={{ minWidth: 180 }} busyLabel="Sending…" doneLabel="Sent">
          Send to Rhys <I.arrow />
        </SubmitButton>
      </div>
    </ClientShell>
  );
}

/** What they sent, to look back on. */
export function IntakeSent({ form, answers, submittedAt }: { form: IntakeBody; answers: Record<string, CheckinAnswer>; submittedAt: string | null }) {
  return (
    <ClientShell active="today" hideTabs live>
      {/* Sending revalidates the page, so this can replace the form's own "Sent to Rhys" screen
          straight away: same heading either way, with the form's name above it */}
      <BackLink href="/app" label="Today" />
      <header className="app-top"><div><div className="label">{form.title}</div><h1 className="d-l" style={{ margin: "4px 0 0" }}>Sent to Rhys</h1></div></header>
      <section className="section">
        <p className="lv-empty" style={{ paddingBottom: 0 }}>Sent to Rhys{submittedAt ? ` on ${new Date(submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" })}` : ""}. If Rhys wants anything updated, it&apos;ll show on Today.</p>
        <div className="paper-note iq-done" style={{ marginTop: 14 }}>
          <div>
            <dl>
              {allQuestions(form).filter((q) => answers[q.id] != null && answers[q.id] !== "").map((q) => (
                <div key={q.id}><dt>{q.label}</dt><dd>{String(answers[q.id])}{q.kind === "number" && q.unit ? ` ${q.unit}` : ""}</dd></div>
              ))}
            </dl>
          </div>
        </div>
        <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none", marginTop: 16 }}>Back to today</Link>
      </section>
    </ClientShell>
  );
}
