"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { CoachRail } from "./CoachRail";
import { spring } from "@/lib/motion/tokens";
import { demoProblem } from "@/domain/content/library";
import { CoachLibraryView, demoText } from "./CoachLibraryView";
import { LIBRARY_LIST } from "@/prototype/library";
import { resetContent, useContent } from "@/prototype/content-store";
import { useCoachSetup } from "@/prototype/setup-store";
import { TODAY } from "@/prototype/fixtures";

/** Rhys's library (guides, videos, links, by tier) and the demo link for each exercise. */
export function CoachContent({ tab }: { tab: "library" | "demos" }) {
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  return (
    <div className="cw cs cu au cg">
      <CoachRail current="content" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Content</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Library & demos</h1>
            <div className="sub">What clients can read and watch. Each tier only sees what you aim at it. PDFs live in <Link href="/coach/updates">Announcements & files</Link>.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetContent(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        <div className="cg-tabs" role="tablist" style={{ marginTop: 18 }}>
          <Link role="tab" aria-selected={tab === "library"} className="btn btn-line t-xs" href="/coach/content" style={{ marginRight: 8, textDecoration: "none" }}>Library</Link>
          <Link role="tab" aria-selected={tab === "demos"} className="btn btn-line t-xs" href="/coach/content?tab=demos" style={{ textDecoration: "none" }}>Exercise demos</Link>
        </div>
        {tab === "library" ? <LibraryTab flash={flash} /> : <DemosTab flash={flash} />}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

function LibraryTab({ flash }: { flash: (t: string) => void }) {
  const [c, setC, hydrated] = useContent();
  const [setup] = useCoachSetup();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  return (
    <CoachLibraryView
      items={c.items} tiers={setup.tiers} today={TODAY} flash={flash}
      onSave={async (item) => {
        const it = { ...item, id: item.id.startsWith("new_") ? `ct_${Date.now().toString(36)}` : item.id };
        setC((s) => ({ ...s, items: s.items.some((i) => i.id === it.id) ? s.items.map((i) => (i.id === it.id ? it : i)) : [it, ...s.items] }));
        return null;
      }}
      onToggle={async (i) => { setC((s) => ({ ...s, items: s.items.map((y) => (y.id === i.id ? { ...y, published: !y.published } : y)) })); return null; }}
    />
  );
}

function DemosTab({ flash }: { flash: (t: string) => void }) {
  const [c, setC, hydrated] = useContent();
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const withDemo = LIBRARY_LIST.filter((e) => c.demos[e.id] || e.demo).length;
  return (
    <div className="au-cols">
      <div>
        <h2 className="label au-h">{withDemo} of {LIBRARY_LIST.length} exercises have a demo</h2>
        <table className="cg-table">
          <thead><tr><th>Exercise</th><th>Demo link</th></tr></thead>
          <tbody>
            {LIBRARY_LIST.map((e) => {
              const v = draft[e.id] ?? c.demos[e.id] ?? "";
              const bad = demoProblem(v);
              return (
                <tr key={e.id}>
                  <td><b>{e.name}</b><div className="t-xs dim">{e.equipment}</div></td>
                  <td>
                    <input style={{ width: "100%" }} aria-label={`${e.name} demo link`} value={v} placeholder={e.demo ? `${e.demo.label} (default)` : "https://"} onChange={(ev) => setDraft((d) => ({ ...d, [e.id]: ev.target.value }))}
                      onBlur={() => {
                        if (draft[e.id] === undefined || bad) return;
                        setC((s) => { const demos = { ...s.demos }; if (v.trim()) demos[e.id] = v.trim(); else delete demos[e.id]; return { ...s, demos }; });
                        setDraft((d) => { const { [e.id]: _, ...rest } = d; return rest; });
                        flash(v.trim() ? `${e.name}: demo saved.` : `${e.name}: demo removed.`);
                      }} />
                    <div className="t-xs" style={{ marginTop: 4 }}>{bad ? <span className="au-bad">{bad}</span> : v ? <span className="dim">{demoText(v)}</span> : null}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <aside className="au-side">
        <section className="au-box" aria-label="Demos">
          <div className="label">Demos</div>
          <ul className="au-rules">
            <li>Film your own, or link your own channel. Don&apos;t use other people&apos;s videos or exercise databases.</li>
            <li>Clients see the demo on the exercise in their workout and in Exercises.</li>
            <li>Phase 1: upload a clip straight from your phone.</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}
