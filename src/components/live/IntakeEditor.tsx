"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import "@/components/coach/coach.css";
import { QuestionSections, SectionsPreview } from "@/components/coach/CoachSetup";
import { Pressable } from "@/components/motion/primitives";
import { spring } from "@/lib/motion/tokens";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { allQuestions, EMPTY_INTAKE, intakeProblems, tidyIntake, type IntakeBody } from "@/domain/coaching/client-questions";
import { MAX_QUESTIONS } from "@/domain/coaching/plans";
import type { IntakeState } from "@/server/live/questions";
import { discardIntakeDraftAction, publishIntakeAction, saveIntakeDraftAction, setAskOnJoinAction } from "@/server/actions/questions";
import { RhysRail } from "./RhysRail";
import { BackLink } from "@/components/ui/BackLink";
import "./questions.css";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * Rhys's Initial Q&A: one questionnaire, written once, answered by each client once (and again if
 * Rhys asks). Edits save as a draft a moment after typing stops; clients only ever get what's
 * published.
 */
export function IntakeEditor({ initial, counts }: { initial: IntakeState; counts?: Parameters<typeof RhysRail>[0]["counts"] }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [published, setPublished] = useState(initial.published);
  const [body, setBody] = useState<IntakeBody>(() => structuredClone(initial.draft ?? initial.published?.body ?? EMPTY_INTAKE));
  const [isDraft, setIsDraft] = useState(!!initial.draft);
  const [askOnJoin, setAsk] = useState(initial.askOnJoin);
  const [openQ, setOpenQ] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(body);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const r = await saveIntakeDraftAction(latest.current);
    setSaveError(r.ok ? null : r.error);
  }, []);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

  const edit = (fn: (b: IntakeBody) => IntakeBody) => {
    setBody((cur) => {
      const next = fn(structuredClone(cur));
      latest.current = next;
      setIsDraft(!published || JSON.stringify(next) !== JSON.stringify(published.body));
      return next;
    });
    setProblems([]);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  const publish = () => {
    const p = intakeProblems(tidyIntake(body));
    if (p.length) { setProblems(p); emit("warning"); return; }
    emit("success");
    start(async () => {
      await flush();
      const r = await publishIntakeAction();
      if (!r.ok) { setProblems([r.error]); return; }
      const tidy = tidyIntake(latest.current);
      setPublished({ version: r.version, publishedAt: new Date().toISOString(), body: tidy });
      setBody(tidy);
      latest.current = tidy;
      setIsDraft(false);
      toast({ title: `Q&A v${r.version} published`, body: "Anyone answering from now gets this version." });
    });
  };

  const discard = () => {
    if (!published) return;
    emit("selection");
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    start(async () => {
      await discardIntakeDraftAction();
      const b = structuredClone(published.body);
      setBody(b);
      latest.current = b;
      setIsDraft(false);
      setProblems([]);
      toast({ title: "Changes thrown away", body: "Back to what's live." });
    });
  };

  const toggleAsk = () => {
    const on = !askOnJoin;
    emit("selection");
    setAsk(on);
    start(async () => {
      const r = await setAskOnJoinAction(on);
      if (!r.ok) { setAsk(!on); return; }
      toast({ title: on ? "New clients get asked" : "New clients won't be asked", body: on ? "Anyone you add from now on sees it on Today when they join." : "You can still ask someone from their page." });
    });
  };

  return (
    <div className="cw cs">
      <RhysRail counts={counts} />
      <main className="main">
        <div className="mh">
          <div>
            <BackLink href="/rhys/setup" label="Questions & habits" className="mh-back" />
            <div className="label">Set up</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Initial Q&amp;A</h1>
            <div className="sub">What you ask every client once, when they start. You see the answers on their page. Nothing changes for anyone until you publish.</div>
          </div>
        </div>

        <div className={`cs-status ${isDraft ? "draft" : ""}`} aria-live="polite">
          {isDraft ? (
            <>
              <span><b>Not published.</b> {published ? `Clients still get v${published.version} from ${fmtDate(published.publishedAt)}.` : "Nobody gets anything until you publish."}</span>
              {published && <button className="btn btn-ghost" onClick={discard} disabled={pending}>Throw away changes</button>}
              <Pressable className="btn btn-accent" feedback={null} onClick={publish} disabled={pending}>Publish</Pressable>
            </>
          ) : published ? (
            <span>Live · v{published.version}, published {fmtDate(published.publishedAt)}. {initial.answered} {initial.answered === 1 ? "client has" : "clients have"} answered. Edit anything below and it saves as a draft.</span>
          ) : (
            <span>Nothing written yet.</span>
          )}
        </div>
        {problems.length > 0 && <ul className="cs-problems" role="alert" style={{ color: "var(--attention)", marginTop: 8 }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {saveError && <p className="lv-msg err" role="alert">{saveError}</p>}

        <div className="qe-switch">
          <button role="switch" aria-checked={askOnJoin} aria-label="Ask new clients when they join" onClick={toggleAsk} disabled={pending}><motion.span initial={false} animate={{ x: askOnJoin ? 18 : 0 }} transition={spring.press} /></button>
          <span>
            <b>Ask new clients when they join</b>
            <span className="t-xs muted">It&apos;s a step when they join and a row on their Today until they send it. Anyone already here is only asked if you ask them from their page.</span>
          </span>
        </div>

        <div className="cs-editor">
          <div className="cs-row2">
            <label className="cs-field"><span>Name clients see</span><input value={body.title} onChange={(e) => edit((x) => ({ ...x, title: e.target.value }))} /></label>
            <label className="cs-field"><span>A line at the top (optional)</span><input value={body.intro ?? ""} placeholder="e.g. Take your time. The more you tell me, the better I can help." onChange={(e) => edit((x) => ({ ...x, intro: e.target.value }))} /></label>
          </div>
          <QuestionSections sections={body.sections} edit={(fn) => edit((x) => ({ ...x, sections: fn(x.sections) }))} openQ={openQ} setOpenQ={setOpenQ} emit={emit} maxQuestions={MAX_QUESTIONS} />
        </div>
      </main>

      <aside className="cs-preview" aria-label="Client preview">
        <div className="label" style={{ marginBottom: 10 }}>What clients see</div>
        <div className="cs-phone">
          <div className="ci cs-ci">
            <div className="cs-ci-top"><div className="d-s">{body.title || "Q&A"}</div>{body.intro && <p className="t-xs muted" style={{ margin: "4px 0 0" }}>{body.intro}</p>}</div>
            <SectionsPreview key={allQuestions(body).map((q) => q.id).join()} sections={body.sections} />
          </div>
        </div>
        <p className="t-xs dim" style={{ marginTop: 10 }}>{isDraft ? "This is your draft." : "This is what clients get now."} Tap around, nothing is saved from here.</p>
      </aside>
    </div>
  );
}
