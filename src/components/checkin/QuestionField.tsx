"use client";

import "./questions.css";
import type { CheckinAnswer } from "@/lib/offline/db";
import type { Question } from "@/domain/coaching/plans";

/**
 * One check-in question, as the client sees it. The coach builder's preview uses this
 * exact component, so what Rhys previews is what the client gets.
 */
export function QuestionField({ q, value, onChange, missing, onTap, idPrefix = "" }: {
  q: Question;
  value: CheckinAnswer | undefined;
  onChange: (v: CheckinAnswer) => void;
  missing?: boolean;
  /** called inside the tap for scale/choice, so haptics fire synchronously */
  onTap?: () => void;
  idPrefix?: string;
}) {
  const inputId = `${idPrefix}in-${q.id}`;
  const label = q.label || "Untitled question";
  return (
    <div id={`${idPrefix}q-${q.id}`} className={`ci-q ${missing ? "miss" : ""}`}>
      <label className="ci-ql" htmlFor={inputId}>
        {label}{q.required ? <span className="req" aria-label="required">*</span> : <span className="opt">optional</span>}
      </label>
      {q.kind === "number" && (
        <div className="ci-num">
          <input
            id={inputId}
            inputMode="decimal"
            value={value == null ? "" : String(value)}
            onChange={(e) => { const t = e.target.value.replace(/[^0-9.]/g, ""); onChange(t === "" ? null : t.endsWith(".") ? t : Number(t)); }}
          />
          <span>{q.unit}</span>
        </div>
      )}
      {q.kind === "scale" && (
        <>
          <div className="ci-scale" role="radiogroup" aria-label={label}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => { onTap?.(); onChange(n); }}>{n}</button>
            ))}
          </div>
          {(q.low || q.high) && <div className="ci-ends"><span>{q.low}</span><span>{q.high}</span></div>}
        </>
      )}
      {q.kind === "choice" && (
        <div className="ci-choice" role="radiogroup" aria-label={label}>
          {(q.options ?? []).filter((o) => o.trim()).map((o) => (
            <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => { onTap?.(); onChange(value === o ? null : o); }}>{o}</button>
          ))}
        </div>
      )}
      {q.kind === "text" && (
        <textarea id={inputId} rows={3} maxLength={2000} placeholder={q.placeholder} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} />
      )}
      {q.help && <div className="ci-help">{q.help}</div>}
      {missing && <div className="ci-missmsg">Fill this one in</div>}
    </div>
  );
}
