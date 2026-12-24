import Link from "next/link";
import { focusProgress, showAt, type FocusView } from "@/domain/coaching/published-focus";

/** What Rhys and the client agreed, as the client sees it: the words, how it's going, and one place to go. */
export function FocusCard({ f, today, onWatch, preview }: { f: FocusView; today: string; onWatch?: () => void; preview?: boolean }) {
  return (
    <section className="fc" aria-label="Your focus">
      <div className="rx-h">Your focus</div>
      <p className="fc-b">{f.body}</p>
      <p className="fc-p num">{focusProgress(f, today)}</p>
      {(f.href || f.loomAt != null) && (
        <div className="fc-acts">
          {f.href && !f.gone && (preview ? <span className="fc-go">{f.action}</span> : <Link prefetch={false} className="fc-go" href={f.href}>{f.action}</Link>)}
          {f.loomAt != null && (onWatch ? <button type="button" onClick={onWatch}>Watch from {showAt(f.loomAt)}</button> : <span>Watch from {showAt(f.loomAt)}</span>)}
        </div>
      )}
    </section>
  );
}
