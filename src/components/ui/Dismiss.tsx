"use client";

import { useEffect, useRef } from "react";
import "./nav.css";

/**
 * Sheets, drawers and modals close three ways: the × in the corner, Escape, and a tap on the
 * backdrop. This hook does Escape (only the top-most open one answers) and puts focus back where
 * it was when the sheet shuts.
 */
const stack: symbol[] = [];
export function useDismiss(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = Symbol("sheet");
    stack.push(me);
    const back = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || stack[stack.length - 1] !== me) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [open]);
}

/** The × in a sheet's top right corner: 44px, labelled for screen readers. */
export function CloseX({ onClose, label = "Close" }: { onClose: () => void; label?: string }) {
  return <button type="button" className="sheet-x" aria-label={label} onClick={onClose}>×</button>;
}
