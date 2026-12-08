"use client";

import { useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import { DemoPlayer } from "./DemoPlayer";
import { I } from "./icons";
import "./extras.css";
import "./workout.css";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { CATEGORIES, searchContent, type Category, type ContentItem } from "@/domain/content/library";

const KIND_TEXT: Record<ContentItem["kind"], string> = { video: "Video", read: "Read", link: "Link" };

export interface LibraryViewProps {
  /** what this client can see, newest first: already filtered to their tier */
  items: ContentItem[];
  hydrated: boolean;
  live?: boolean;
  protoBar?: ReactNode;
}

/** Rhys's guides and videos, for this client's tier only. Videos load when tapped. */
export function LibraryView({ items: mine, hydrated, live = false, protoBar }: LibraryViewProps) {
  const { emit } = useFeedback();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const shown = searchContent(mine, q, cat);
  const cats = CATEGORIES.filter((k) => mine.some((i) => i.category === k));

  return (
    <ClientShell active={live ? "today" : "coach"} live={live}>
      {protoBar}
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Library</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>From Rhys&apos;s shelf</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Short guides and videos. Picked for where you&apos;re at.</p>
      </section>
      <section className="section" aria-label="Find" style={{ paddingBottom: 16 }}>
        <label className="xx-f"><span>Search</span><input type="search" value={q} placeholder="Like 'eating out'" onChange={(e) => setQ(e.target.value)} /></label>
        <div className="xx-chips" role="radiogroup" aria-label="Category" style={{ marginTop: 12 }}>
          <button className="xx-chip" role="radio" aria-checked={cat === null} onClick={() => { emit("selection"); setCat(null); }}>All</button>
          {cats.map((k) => <button key={k} className="xx-chip" role="radio" aria-checked={cat === k} onClick={() => { emit("selection"); setCat(k); }}>{k}</button>)}
        </div>
      </section>
      <section className="section" aria-label="Items">
        {!hydrated ? null : mine.length === 0 ? <p className="fr-empty">Nothing here yet. Rhys adds guides and videos over time.</p> : shown.length === 0 ? <p className="fr-empty">Nothing matches that.</p> : (
          <ul className="xx-list">
            {shown.map((i) => (
              <li key={i.id} style={{ display: "block" }}>
                {i.kind === "link" ? (
                  <a className="lb-row" href={i.url} target="_blank" rel="noopener noreferrer">
                    <span><span className="t">{i.title}</span><span className="s" style={{ display: "block" }}>{i.category} · Link{i.summary ? ` · ${i.summary}` : ""}</span></span>
                    <I.chevron />
                  </a>
                ) : (
                  <>
                    <button className="lb-row" aria-expanded={open === i.id} onClick={() => { emit("selection"); setOpen(open === i.id ? null : i.id); }}>
                      <span><span className="t">{i.title}</span><span className="s" style={{ display: "block" }}>{i.category} · {KIND_TEXT[i.kind]}{i.minutes ? ` · ${i.minutes} min` : ""}</span></span>
                      <I.chevron />
                    </button>
                    {open === i.id && (
                      <div className="lb-open">
                        {i.kind === "video" ? <DemoPlayer url={i.url} name={i.title} /> : (
                          <div className="paper-note lb-read"><span className="pr" /><div>{(i.body ?? "").split(/\n\s*\n/).map((p, n) => <p key={n}>{p}</p>)}{i.summary && <div className="pl" style={{ marginTop: 8 }}>{i.summary}</div>}</div></div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
