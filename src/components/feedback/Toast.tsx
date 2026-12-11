"use client";

import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { tween, ui } from "@/lib/motion/tokens";
import "./toast.css";

/**
 * A short "done" note after someone does something (booked, logged, sent). It says what happened
 * and what happens next, in one line each. It never blocks: tap through it, or tap it to close.
 * Haptics stay with the button that caused it (useFeedback inside the gesture).
 */
export interface ToastMsg {
  title: string;
  body?: string;
  /** one optional action, e.g. Undo. The toast stays a little longer when it has one. */
  action?: { label: string; onClick: () => void };
  /** "problem" when something didn't go through: no green tick, a plain mark instead */
  tone?: "ok" | "problem";
}

const Ctx = createContext<(t: ToastMsg) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<(ToastMsg & { id: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((t: ToastMsg) => {
    const id = Date.now();
    setMsg({ ...t, id });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), t.action ? 6500 : 4000);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        <AnimatePresence>
          {msg && (
            <motion.div
              key={msg.id}
              className="toast"
              role="status"
              style={{ transformOrigin: "top center" }}
              initial={{ opacity: 0, scale: ui.enterScale, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: tween.toast.in }}
              exit={{ opacity: 0, scale: ui.enterScale, transition: tween.toast.out }}
            >
              <button type="button" className="toast-main" onClick={() => setMsg(null)}>
                <span className={msg.tone === "problem" ? "toast-tick problem" : "toast-tick"} aria-hidden>{msg.tone === "problem" ? "!" : "✓"}</span>
                <span><span className="toast-t">{msg.title}</span>{msg.body && <span className="toast-b">{msg.body}</span>}</span>
              </button>
              {msg.action && (
                <button type="button" className="toast-act" onClick={() => { msg.action!.onClick(); setMsg(null); }}>{msg.action.label}</button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
