"use client";

import { useState, type ReactNode } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { parseDemoUrl } from "@/domain/content/demo";
import { CATEGORIES, contentProblems, type Category, type ContentItem, type ContentKind } from "@/domain/content/library";

const KINDS: { id: ContentKind; label: string }[] = [{ id: "read", label: "Short read" }, { id: "video", label: "Video" }, { id: "link", label: "Link" }];
export const demoText = (url: string) => {
  const d = parseDemoUrl(url);
  if (!d) return "";
  return d.kind === "youtube" ? "YouTube, privacy mode, loads on tap" : d.kind === "vimeo" ? "Vimeo, loads on tap" : d.kind === "loom" ? "Loom, loads on tap" : d.kind === "video" ? "Your own video" : `Opens ${d.host}`;
};

export interface CoachLibraryViewProps {
  items: ContentItem[];
  tiers: { id: string; name: string }[];
  today: string;
  /** save an item; returns an error or null */
  onSave: (item: ContentItem, publish: boolean) => Promise<string | null>;
  /** put it live, or take it down */
  onToggle: (item: ContentItem) => Promise<string | null>;
  flash: (text: string) => void;
  /** live: draws the page header, with the Add button for its top-right slot */
  head?: (add: ReactNode) => ReactNode;
}

/** Rhys's library: guides, videos and links, each aimed at tiers. Shared by demo and live. */
export function CoachLibraryView({ items, tiers, today, onSave, onToggle, flash, head }: CoachLibraryViewProps) {
  const { emit } = useFeedback();
  const [draft, setDraft] = useState<ContentItem | null>(null);
  const [busy, setBusy] = useState(false);
  const blank = (): ContentItem => ({ id: `new_${Date.now().toString(36)}`, title: "", kind: "read", category: "Training", tierIds: [], published: false, addedAt: today });
  const tierName = (id: string) => tiers.find((t) => t.id === id)?.name ?? "A tier that's gone";
  const problems = draft ? contentProblems(draft) : [];
  const save = async (publish: boolean) => {
    if (!draft || problems.length || busy) return;
    setBusy(true);
    const err = await onSave({ ...draft, published: publish }, publish);
    setBusy(false);
    if (err) { emit("warning"); flash(err); return; }
    emit("confirm");
    setDraft(null);
    flash(publish ? "Live in the library." : "Saved as a draft.");
  };

  const addBtn = <button className={head ? "btn btn-accent" : "btn btn-accent t-xs"} onClick={() => setDraft(blank())}>Add something</button>;
  return (
    <>
    {head?.(addBtn)}
    <div className="au-cols">
      <div>
        <div className="cu-sec-head" style={{ marginTop: 22 }}>
          <h2 className="label">{items.length} {items.length === 1 ? "item" : "items"}</h2>
          {!head && addBtn}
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
                  {tiers.map((t) => (
                    <label key={t.id} className="au-email"><input type="checkbox" checked={draft.tierIds.includes(t.id)} onChange={(e) => setDraft({ ...draft, tierIds: e.target.checked ? [...draft.tierIds, t.id] : draft.tierIds.filter((x) => x !== t.id) })} />{t.name}</label>
                  ))}
                </div>
              </fieldset>
            </div>
            {problems.length > 0 && draft.title && <ul className="cu-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button className="btn btn-accent t-xs" disabled={problems.length > 0 || busy} onClick={() => save(true)}>Put it live</button>
              <button className="btn btn-line t-xs" disabled={problems.length > 0 || busy} onClick={() => save(false)}>Save draft</button>
              <button className="btn btn-ghost t-xs" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        )}
        <ul className="au-list" style={{ marginTop: 14 }}>
          {items.length === 0 && !draft && <p className="t-s muted">Nothing yet. Add a short read or a link to get clients started.</p>}
          {items.map((i) => (
            <li key={i.id} className="au-row">
              <div className="lib-row">
                <div>
                  <div><b>{i.title}</b><span className={i.published ? "chip calm" : "chip"} style={{ marginLeft: 8 }}>{i.published ? "Live" : "Draft"}</span></div>
                  <div className="t-s muted">{i.category} · {KINDS.find((k) => k.id === i.kind)?.label} · {i.tierIds.length ? i.tierIds.map(tierName).join(", ") : "Every tier"}</div>
                </div>
                <div className="lib-acts">
                  <button className="btn btn-line btn-sm" aria-label={`Edit ${i.title}`} onClick={() => setDraft(i)}>Edit</button>
                  <button className="btn btn-line btn-sm" onClick={async () => { const err = await onToggle(i); flash(err ?? (i.published ? "Taken out of the library." : "Live in the library.")); }}>{i.published ? "Take down" : "Put live"}</button>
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
    </>
  );
}

