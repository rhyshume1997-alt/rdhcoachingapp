"use client";

import { useEffect, useRef, useState } from "react";

/** A note that shows its first line, with "More" to open the rest underneath. Short notes just show. */
export function FoldText({ text, lead, className }: { text: string; lead?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(text.includes("\n") || text.length > 60);
  const ref = useRef<HTMLSpanElement>(null);
  // "More" only when the words don't fit on one line
  useEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(text.includes("\n") || el.scrollWidth > el.clientWidth + 1);
  }, [text, open]);
  return (
    <div className={`fold${open ? " open" : ""}${className ? ` ${className}` : ""}`}>
      <span ref={ref} className="fold-t">{lead && <b>{lead} </b>}{text}</span>
      {(long || open) && (
        <button type="button" className="fold-b" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "More"}</button>
      )}
    </div>
  );
}

/** A text box that sits on one line, and opens up to show everything while you're typing in it. */
export function GrowText({ value, onChange, placeholder, maxLength, label }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number; label?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (focus) el.style.height = `${el.scrollHeight + 2}px`;
  }, [value, focus]);
  return (
    <textarea ref={ref} className={`grow${focus ? " open" : ""}`} rows={1} aria-label={label} placeholder={placeholder} maxLength={maxLength} value={value}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onChange={(e) => onChange(e.target.value)} />
  );
}
