"use client";

import { useConfirm } from "@/components/ui/Confirm";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import Link from "next/link";
import { useState } from "react";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { allQuestions } from "@/domain/coaching/client-questions";
import type { ClientQuestions } from "@/server/live/questions";
import { askIntakeAction } from "@/server/actions/questions";
import { QuestionTweaks } from "./QuestionTweaks";
import "./questions.css";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });

/** Rhys reads one client's Q&A answers, against the questions they were asked, and can ask again. */
export function IntakeAnswers({ clientId, name, intake }: { clientId: string; name: string; intake: ClientQuestions["intake"] }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const first = name.split(" ")[0] ?? name;
  const { status, sent } = intake;

  if (status === "none") {
    return <div className="lv-card"><p className="lv-msg" style={{ margin: 0 }}>You haven&apos;t published your Q&amp;A yet. <Link href="/rhys/setup/intake">Write it</Link> and you can ask {first} to fill it in.</p></div>;
  }

  const [askFirst, confirmNode] = useConfirm();
  const ask = async () => {
    // asking again opens the Q&A back up on their Today: check first
    if (status === "done" && !(await askFirst({ title: `Ask ${first} again?`, body: `It goes back on ${first}'s Today with what they sent filled in, until they send it again.`, yes: `Ask ${first} again`, no: "Not now" }))) return;
    emit("confirm");
    setError(null);
    start(async () => {
      const r = await askIntakeAction(clientId);
      if (!r.ok) { setError(r.error); return; }
      toast({ title: `Asked ${first}`, body: "It's on their Today until they send it." });
    });
  };

  const line = status === "done" ? `Answered ${day(sent!.submittedAt)}${sent && !sent.current ? ` on an older version (v${sent.version})` : ""}.`
    : status === "started" ? `${first} has started but hasn't sent it yet.`
    : status === "todo" ? `Asked${intake.reopenedAt ? ` ${day(intake.reopenedAt)}` : ""}. ${first} hasn't answered yet.`
    : `${first} hasn't been asked.`;
  const vals = (v: unknown) => (v == null || v === "" ? "–" : String(v));

  return (
    <div className="lv-card">
      {confirmNode}
      <div className="qa-head">
        <span className="lv-msg" style={{ margin: 0 }}>{line}</span>
        <div className="lv-acts">
          {(status === "done" || status === "not_asked") && (
            <Pressable className="btn btn-accent" feedback={null} onClick={() => void ask()} disabled={pending}>{status === "done" ? "Ask again" : `Ask ${first}`}</Pressable>
          )}
          <button className="btn btn-line" onClick={() => { setEditing((x) => !x); emit("selection"); }} aria-expanded={editing}>{editing ? "Done changing questions" : `Change ${first}'s questions`}</button>
        </div>
      </div>
      {error && <p className="lv-msg err" role="alert">{error}</p>}
      {status !== "done" && sent && <p className="t-xs dim" style={{ margin: "14px 0 0" }}>What {first} sent last time, {day(sent.submittedAt)}:</p>}
      {sent && sent.answers && (
        sent.form.sections.map((s) => (
          <div key={s.id} className="qa-sec">
            <div className="label">{s.title}</div>
            <dl className="lv-qa">
              {s.questions.map((q) => (
                <div key={q.id} style={{ display: "contents" }}><dt>{q.label}</dt><dd>{vals(sent.answers[q.id])}{q.kind === "number" && q.unit && sent.answers[q.id] != null ? ` ${q.unit}` : ""}</dd></div>
              ))}
            </dl>
          </div>
        ))
      )}
      {sent && allQuestions(sent.form).length === 0 && <p className="lv-msg">No questions on that version.</p>}
      {editing && (
        <div style={{ marginTop: 16 }}>
          <QuestionTweaks clientId={clientId} name={name} which="intake" form={intake.form} initial={intake.tweak} formName="your Q&A"
            emptyNote="Publish your Q&A first." />
          <p className="t-xs dim" style={{ marginTop: 8 }}>Changes show next time {first} opens it. If they&apos;ve already answered, ask again.</p>
        </div>
      )}
    </div>
  );
}
