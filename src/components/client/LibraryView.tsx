"use client";

import { Empty, PageHeader, backTo } from "@/components/client/ui/Ui";
import { useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import { DemoPlayer } from "./DemoPlayer";
import { I } from "./icons";
import "./extras.css";
import "./workout.css";
import "./from-rhys.css";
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
      <PageHeader back={backTo(live ? "today" : "coach", !!live)} eyebrow="Library" title="From Rhys's shelf" lede="Short guides and videos. Picked for where you're at." />
      <section className="section" aria-label="Find" style={{ paddingBottom: 16 }}>
        <label className="xx-f"><span>Search</span><input type="search" value={q} placeholder="Like 'eating out'" onChange={(e) => setQ(e.target.value)} /></label>
        <div className="xx-chips" role="radiogroup" aria-label="Category" style={{ marginTop: 12 }}>
          <button className="xx-chip" role="radio" aria-checked={cat === null} onClick={() => { emit("selection"); setCat(null); }}>All</button>
          {cats.map((k) => <button key={k} className="xx-chip" role="radio" aria-checked={cat === k} onClick={() => { emit("selection"); setCat(k); }}>{k}</button>)}
        </div>
      </section>
      <section className="section" aria-label="Items">
        {!hydrated ? null : mine.length === 0 ? <Empty>Nothing here yet. Rhys adds guides and videos over time, and they&apos;ll show up here.</Empty> : shown.length === 0 ? <Empty>Nothing matches that. Try another word, or pick All.</Empty> : (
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
