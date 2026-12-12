"use client";

import { factLabel, pubmedUrl, type LiftFact } from "@/domain/engagement/lift-facts";
import "./lift-fact.css";

/**
 * One "Did you know" line with its PubMed source. `rest` is the small muted line under the rest
 * timer (three lines at most); `paper` is the reading block on the finish screen. `pr` swaps the label
 * for one that sits next to a PB; `inpaper` sits inside the paper PB card.
 */
export function LiftFactLine({ fact, variant, pr }: { fact: LiftFact; variant: "rest" | "paper" | "inpaper"; pr?: boolean }) {
  const label = factLabel(pr ? "pr" : "plain");
  return (
    <aside className={`lf lf-${variant}`} aria-label={label} data-fact={fact.id}>
      <div className="lf-h">
        <span className="lf-l">{label}</span>
        <a className="lf-src" href={pubmedUrl(fact.pmid)} target="_blank" rel="noopener noreferrer" title={fact.source} onPointerDown={(e) => e.stopPropagation()}>
          Source<span className="sr-only">: {fact.source}, on PubMed (opens in a new tab)</span>
        </a>
      </div>
      <p className="lf-t">{fact.text}</p>
    </aside>
  );
}
