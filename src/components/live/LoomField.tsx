"use client";

import { parseLoomUrl } from "@/domain/coaching/loom";
import "./review.css";

/**
 * Beside Rhys's reply: paste a Loom share link to send a video with it, or instead of words.
 * Checked here as he types and again on the server. Nothing from Loom loads on this page.
 */
export function LoomField({ value, onChange, id, name }: { value: string; onChange: (v: string) => void; id: string; name?: string }) {
  const v = value.trim();
  const ok = v ? parseLoomUrl(v) : null;
  const hint = `lm-${id}`;
  return (
    <div className="lm-field">
      <label htmlFor={`lm-in-${id}`} className="lm-l">Loom video</label>
      <input id={`lm-in-${id}`} type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={500}
        placeholder="https://www.loom.com/share/…" value={value} onChange={(e) => onChange(e.target.value)}
        aria-describedby={hint} aria-invalid={v && !ok ? true : undefined} />
      <span id={hint} className={`lm-hint${v && !ok ? " err" : ""}`}>
        {!v ? "Optional. Paste the share link. You can send a video on its own."
          : ok ? `${name ?? "They"} get${name ? "s" : ""} a tap-to-play video with your reply.`
          : "That's not a Loom share link."}
      </span>
    </div>
  );
}
