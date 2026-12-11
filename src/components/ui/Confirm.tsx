"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { tween, ui } from "@/lib/motion/tokens";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { CloseX, useDismiss } from "./Dismiss";
import "./confirm.css";

/**
 * "Are you sure?" for the big or one-way things (archiving a client, publishing to many, taking
 * something down), in the app's own look instead of the browser's box. The question says what
 * happens; the yes button says the action ("Archive Sam"), never just "OK". Escape, the × and a
 * tap outside all mean no.
 *
 *   const [ask, confirmNode] = useConfirm();
 *   if (!(await ask({ title: "Archive Sam?", body: "...", yes: "Archive Sam" }))) return;
 *   ...render {confirmNode} somewhere in the component
 */
export interface ConfirmOpts { title: string; body?: ReactNode; yes: string; no?: string }

export function useConfirm(): [(o: ConfirmOpts) => Promise<boolean>, ReactNode] {
  const [open, setOpen] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((res) => {
    resolver.current?.(false);
    resolver.current = res;
    setOpen(o);
  }), []);
  const answer = useCallback((v: boolean) => { resolver.current?.(v); resolver.current = null; setOpen(null); }, []);
  useEffect(() => () => resolver.current?.(false), []);
  return [ask, <ConfirmDialog key="confirm" o={open} onAnswer={answer} />];
}

function ConfirmDialog({ o, onAnswer }: { o: ConfirmOpts | null; onAnswer: (v: boolean) => void }) {
  const { emit } = useFeedback();
  useDismiss(!!o, () => onAnswer(false));
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (o) yes.current?.focus(); }, [o]);
  return (
    <AnimatePresence>
      {o && (
        <motion.div className="cf-back" key="cf" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.popover.in }} exit={{ opacity: 0, transition: tween.popover.out }}
          onClick={(e) => { if (e.target === e.currentTarget) onAnswer(false); }}>
          <motion.div className="cf" role="alertdialog" aria-modal="true" aria-labelledby="cf-t"
            initial={{ opacity: 0, scale: ui.enterScale }} animate={{ opacity: 1, scale: 1, transition: tween.popover.in }} exit={{ opacity: 0, scale: ui.enterScale, transition: tween.popover.out }}>
            <CloseX onClose={() => onAnswer(false)} />
            <h2 id="cf-t" className="cf-t">{o.title}</h2>
            {o.body && <div className="cf-b">{o.body}</div>}
            <div className="cf-acts">
              <button ref={yes} type="button" className="btn btn-accent" onClick={() => { emit("confirm"); onAnswer(true); }}>{o.yes}</button>
              <button type="button" className="btn btn-line" onClick={() => onAnswer(false)}>{o.no ?? "Cancel"}</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
