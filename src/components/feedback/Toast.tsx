"use client";

import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { spring } from "@/lib/motion/tokens";
import "./toast.css";

/**
 * A short "done" note after someone does something (booked, logged, sent). It says what happened
 * and what happens next, in one line each. It never blocks: tap through it, or tap it to close.
 * Haptics stay with the button that caused it (useFeedback inside the gesture).
 */
export interface ToastMsg { title: string; body?: string }

const Ctx = createContext<(t: ToastMsg) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<(ToastMsg & { id: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((t: ToastMsg) => {
    const id = Date.now();
    setMsg({ ...t, id });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), 4000);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        <AnimatePresence>
          {msg && (
            <motion.button
              key={msg.id}
              type="button"
              className="toast"
              role="status"
              onClick={() => setMsg(null)}
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.snap}
            >
              <span className="toast-tick" aria-hidden>✓</span>
              <span><span className="toast-t">{msg.title}</span>{msg.body && <span className="toast-b">{msg.body}</span>}</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
