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
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { parseDemoUrl } from "@/domain/content/demo";
import { CATEGORIES, contentProblems, demoProblem, type Category, type ContentItem, type ContentKind } from "@/domain/content/library";
import { LIBRARY_LIST } from "@/prototype/library";
import { resetContent, useContent } from "@/prototype/content-store";
import { useCoachSetup } from "@/prototype/setup-store";
import { TODAY } from "@/prototype/fixtures";

const KINDS: { id: ContentKind; label: string }[] = [{ id: "read", label: "Short read" }, { id: "video", label: "Video" }, { id: "link", label: "Link" }];
const demoText = (url: string) => {
  const d = parseDemoUrl(url);
  if (!d) return "";
  return d.kind === "youtube" ? "YouTube, privacy mode, loads on tap" : d.kind === "vimeo" ? "Vimeo, loads on tap" : d.kind === "loom" ? "Loom, loads on tap" : d.kind === "video" ? "Your own video" : `Opens ${d.host}`;
};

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

const blank = (): ContentItem => ({ id: `ct_${Date.now().toString(36)}`, title: "", kind: "read", category: "Training", tierIds: [], published: false, addedAt: TODAY });

function LibraryTab({ flash }: { flash: (t: string) => void }) {
  const [c, setC, hydrated] = useContent();
  const [setup] = useCoachSetup();
  const { emit } = useFeedback();
  const [draft, setDraft] = useState<ContentItem | null>(null);
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const tierName = (id: string) => setup.tiers.find((t) => t.id === id)?.name ?? id;
  const problems = draft ? contentProblems(draft) : [];
  const save = (publish: boolean) => {
    if (!draft || problems.length) return;
    emit("confirm");
    const item = { ...draft, published: publish };
    setC((s) => ({ ...s, items: s.items.some((i) => i.id === item.id) ? s.items.map((i) => (i.id === item.id ? item : i)) : [item, ...s.items] }));
    setDraft(null);
    flash(publish ? "Live in the library." : "Saved as a draft.");
  };

  return (
    <div className="au-cols">
      <div>
        <div className="cu-sec-head" style={{ marginTop: 22 }}>
          <h2 className="label">{c.items.length} items</h2>
          <button className="btn btn-accent t-xs" onClick={() => setDraft(blank())}>Add something</button>
        </div>
        {draft && (
          <div className="cu-compose" role="group" aria-label="Edit item">
            <div className="cu-grid">
              <label className="cs-field wide"><span>Title</span><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
              <label className="cs-field"><span>Kind</span>
                <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ContentKind })}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
              </label>
              <label className="cs-field"><span>Category</span>
                <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as Category })}>{CATEGORIES.map((k) => <option key={k}>{k}</option>)}</select>
              </label>
              {draft.kind === "read" ? (
                <label className="cs-field wide"><span>Text (blank line between paragraphs)</span><textarea rows={6} value={draft.body ?? ""} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
              ) : (
                <label className="cs-field wide"><span>Link {draft.url && !problems.length ? <em className="cu-count">{demoText(draft.url)}</em> : null}</span><input value={draft.url ?? ""} placeholder="https://" onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></label>
              )}
              <label className="cs-field"><span>One line under the title</span><input value={draft.summary ?? ""} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></label>
              <label className="cs-field"><span>Minutes (optional)</span><input type="number" min={1} max={120} value={draft.minutes ?? ""} onChange={(e) => setDraft({ ...draft, minutes: e.target.value ? Number(e.target.value) : undefined })} /></label>
              <fieldset className="cs-field wide" style={{ border: 0, padding: 0, margin: 0 }}>
                <span>Who sees it (none ticked means every tier)</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 4 }}>
                  {setup.tiers.map((t) => (
                    <label key={t.id} className="au-email"><input type="checkbox" checked={draft.tierIds.includes(t.id)} onChange={(e) => setDraft({ ...draft, tierIds: e.target.checked ? [...draft.tierIds, t.id] : draft.tierIds.filter((x) => x !== t.id) })} />{t.name}</label>
                  ))}
                </div>
              </fieldset>
            </div>
            {problems.length > 0 && draft.title && <ul className="cu-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button className="btn btn-accent t-xs" disabled={problems.length > 0} onClick={() => save(true)}>Put it live</button>
              <button className="btn btn-line t-xs" disabled={problems.length > 0} onClick={() => save(false)}>Save draft</button>
              <button className="btn btn-ghost t-xs" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        )}
        <ul className="au-list" style={{ marginTop: 14 }}>
          {c.items.map((i) => (
            <li key={i.id} className={`au-row${i.published ? "" : " off"}`}>
              <div className="cg-goal" style={{ border: 0, padding: 0 }}>
                <div className="h">
                  <b>{i.title}</b>
                  <span className="au-tag">{i.published ? "Live" : "Draft"}</span>
                </div>
                <div className="t-s muted">{i.category} · {KINDS.find((k) => k.id === i.kind)?.label} · {i.tierIds.length ? i.tierIds.map(tierName).join(", ") : "Every tier"}</div>
                <div className="cg-acts">
                  <button className="btn btn-line t-xs" onClick={() => setDraft(i)}>Edit</button>
                  <button className="btn btn-line t-xs" onClick={() => { setC((s) => ({ ...s, items: s.items.map((y) => (y.id === i.id ? { ...y, published: !y.published } : y)) })); flash(i.published ? "Taken out of the library." : "Live in the library."); }}>{i.published ? "Take down" : "Put live"}</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="au-side">
        <section className="au-box" aria-label="Rules">
          <div className="label">What goes in</div>
          <ul className="au-rules">
            <li>Your own videos, or links to your YouTube, Vimeo or Loom. They play in the platform&apos;s own player and only load when tapped.</li>
            <li>Never someone else&apos;s video or a copied guide.</li>
            <li>Links are https only.</li>
            <li>Clients only ever see what&apos;s aimed at their tier. They don&apos;t see what other tiers get.</li>
          </ul>
        </section>
      </aside>
    </div>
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
