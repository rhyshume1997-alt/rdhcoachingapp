"use client";

import { pubmedUrl, type LiftFact } from "@/domain/engagement/lift-facts";
import "./lift-fact.css";

/**
 * One "Did you know" line with its PubMed source. `rest` is the small muted line under the rest
 * timer (three lines at most); `paper` is the reading block on the finish screen.
 */
export function LiftFactLine({ fact, variant }: { fact: LiftFact; variant: "rest" | "paper" }) {
  return (
    <aside className={`lf lf-${variant}`} aria-label="Did you know" data-fact={fact.id}>
      <div className="lf-h">
        <span className="lf-l">Did you know</span>
        <a className="lf-src" href={pubmedUrl(fact.pmid)} target="_blank" rel="noopener noreferrer" title={fact.source} onPointerDown={(e) => e.stopPropagation()}>
          Source<span className="sr-only">: {fact.source}, on PubMed (opens in a new tab)</span>
        </a>
      </div>
      <p className="lf-t">{fact.text}</p>
    </aside>
  );
}
