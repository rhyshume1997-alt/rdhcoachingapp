"use client";

import { useMemo, useState } from "react";
import "./coach.css";
import "./setup.css";
import "./library.css";
import { CoachRail } from "./CoachRail";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { moveItem } from "@/domain/coaching/plans";
import { MOVEMENT_LABEL, musclesLabel, pickCandidates, ruleFor, swapOptions, type LibraryExercise, type Movement, type SwapRule } from "@/domain/training/swaps";
import { LIBRARY, LIBRARY_LIST } from "@/prototype/library";
import { resetSwapRules, useSwapRules } from "@/prototype/swap-store";

const MOVEMENTS = [...new Set(LIBRARY_LIST.map((e) => e.movement))] as Movement[];

/** Rhys's exercise library: which swaps clients get when the kit's taken. */
export function CoachLibrary() {
  const { emit } = useFeedback();
  const [rules, setRules, hydrated] = useSwapRules();
  const [sel, setSel] = useState("ex_back_squat");
  const [q, setQ] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };

  const ex = LIBRARY[sel]!;
  const rule = ruleFor(rules, sel);
  const setRule = (next: SwapRule) => setRules((r) => ({ ...r, [sel]: next }));

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? LIBRARY_LIST.filter((e) => e.name.toLowerCase().includes(t) || musclesLabel(e).toLowerCase().includes(t)) : LIBRARY_LIST;
  }, [q]);
  const candidates = pickCandidates(ex, LIBRARY, rule.picks);
  const preview = swapOptions(ex, LIBRARY, rule);

  if (!hydrated) return <div className="cw cl"><CoachRail current="library" /><main className="main" /></div>;

  return (
    <div className="cw cl cs">
      <CoachRail current="library" />

      <nav className="cl-list" aria-label="Exercises">
        <input className="cl-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an exercise or muscle" aria-label="Find an exercise" />
        {MOVEMENTS.map((m) => {
          const items = shown.filter((e) => e.movement === m);
          if (!items.length) return null;
          return (
            <div key={m} className="cl-group">
              <div className="label">{MOVEMENT_LABEL[m]}</div>
              {items.map((e) => {
                const n = ruleFor(rules, e.id).picks.length;
                return (
                  <button key={e.id} className="cl-item" aria-current={e.id === sel ? "true" : undefined} onClick={() => { setSel(e.id); emit("selection"); }}>
                    <span>{e.name}</span>
                    <span className="cl-n">{n ? `${n} pick${n === 1 ? "" : "s"}` : ""}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Your library · swaps</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>{ex.name}</h1>
            <div className="sub">{ex.equipment} · {musclesLabel(ex)}</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetSwapRules(); flash("Swaps put back to the demo setup"); }}>Reset demo</button>
        </div>

        <p className="cl-intro">When the kit&apos;s taken, a client taps <b>Swap</b> on this exercise and gets these. Your picks go first, in this order. Changes are live for every client straight away.</p>

        <section className="cl-sec" aria-label="Your picks">
          <h2 className="label">Your picks</h2>
          {rule.picks.length === 0 && <p className="t-s muted">No picks yet. Add the ones you&apos;d want them doing instead.</p>}
          <ol className="cl-picks">
            {rule.picks.map((id, i) => {
              const p = LIBRARY[id];
              if (!p) return null;
              return (
                <li key={id} className="cl-pick">
                  <span className="cl-num num">{i + 1}</span>
                  <span className="cl-pname">{p.name}<span className="cl-psub">{p.equipment} · {musclesLabel({ primary: p.primary })}{p.kit === ex.kit ? " · same kit" : ""}</span></span>
                  <span className="cs-acts">
                    <button onClick={() => setRule({ ...rule, picks: moveItem(rule.picks, i, i - 1) })} disabled={i === 0} aria-label={`Move ${p.name} up`}>↑</button>
                    <button onClick={() => setRule({ ...rule, picks: moveItem(rule.picks, i, i + 1) })} disabled={i === rule.picks.length - 1} aria-label={`Move ${p.name} down`}>↓</button>
                    <button onClick={() => { setRule({ ...rule, picks: rule.picks.filter((x) => x !== id) }); emit("confirm"); }} aria-label={`Remove ${p.name}`}>✕</button>
                  </span>
                </li>
              );
            })}
          </ol>
          <label className="cl-add">
            <span className="t-xs muted">Add a pick</span>
            <select value="" aria-label="Add a pick" onChange={(e) => { if (!e.target.value) return; setRule({ ...rule, picks: [...rule.picks, e.target.value] }); emit("confirm"); flash(`${LIBRARY[e.target.value]!.name} added`); }}>
              <option value="">Choose an exercise…</option>
              <Group label={MOVEMENT_LABEL[ex.movement]} items={candidates.filter((c) => c.movement === ex.movement)} />
              <Group label="Other exercises for the same muscles" items={candidates.filter((c) => c.movement !== ex.movement)} />
            </select>
          </label>
        </section>

        <section className="cl-sec">
          <label className="cl-toggle">
            <input type="checkbox" checked={rule.matches} onChange={(e) => { setRule({ ...rule, matches: e.target.checked }); emit("selection"); }} />
            <span>
              <b>Also suggest other {MOVEMENT_LABEL[ex.movement].toLowerCase()} for the same muscles</b>
              <span className="t-xs muted" style={{ display: "block" }}>From your library, after your picks. Anything on the same kit is left out. Turn it off if you only want your picks used.</span>
            </span>
          </label>
        </section>
      </main>

      <aside className="cs-preview" aria-label="Client preview">
        <div className="label" style={{ marginBottom: 10 }}>What a client sees</div>
        <div className="cs-phone cl-phone">
          <div className="label accent">Swap · {ex.name}</div>
          <div className="d-m" style={{ margin: "4px 0 10px" }}>Kit taken?</div>
          {preview.length === 0 && <p className="t-s muted">Nothing to offer. They&apos;ll be told to message you.</p>}
          {preview.some((o) => o.source === "rhys") && <div className="label" style={{ margin: "8px 0 4px" }}>Rhys&apos;s picks</div>}
          {preview.filter((o) => o.source === "rhys").map((o) => <PreviewRow key={o.ex.id} e={o.ex} />)}
          {preview.some((o) => o.source === "match") && <div className="label" style={{ margin: "14px 0 4px" }}>Also hits the same muscles</div>}
          {preview.filter((o) => o.source === "match").map((o) => <PreviewRow key={o.ex.id} e={o.ex} />)}
        </div>
        <p className="t-xs dim" style={{ marginTop: 10 }}>On a short-on-time day with rest-pause or clusters, they only see exercises you&apos;ve allowed those on.</p>
      </aside>

      {toast && <div className="cs-toast" role="status">{toast}</div>}
    </div>
  );
}

function Group({ label, items }: { label: string; items: LibraryExercise[] }) {
  if (!items.length) return null;
  return <optgroup label={label}>{items.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.equipment})</option>)}</optgroup>;
}

function PreviewRow({ e }: { e: LibraryExercise }) {
  return (
    <div className="cl-prow">
      <b>{e.name}</b>
      <span className="t-xs muted">{e.equipment} · {musclesLabel({ primary: e.primary })}</span>
    </div>
  );
}
