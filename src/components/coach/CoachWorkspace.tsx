"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./coach.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { AnimatedNumber, Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { adjustCarbs, diffTargets, kcal, weeklySummary, type DayTypeTarget } from "@/domain/nutrition/macros";
import * as F from "@/prototype/fixtures";

type Filter = "attention" | "checkin" | "prs" | "onboarding" | "all";
const FILTERS: { id: Filter; label: string; test: (c: F.CoachClient) => boolean }[] = [
  { id: "attention", label: "Needs attention", test: (c) => !!c.reason && c.status !== "paused" },
  { id: "checkin", label: "Check-in due", test: (c) => c.flags.includes("checkin_due") },
  { id: "prs", label: "New PRs", test: (c) => c.flags.includes("new_pr") },
  { id: "onboarding", label: "Onboarding", test: (c) => c.status === "onboarding" },
  { id: "all", label: "All", test: () => true },
];

export function CoachWorkspace() {
  const { emit } = useFeedback();
  const [filter, setFilter] = useState<Filter>("attention");
  const rows = useMemo(() => F.coachClients.filter(FILTERS.find((f) => f.id === filter)!.test), [filter]);
  const [selId, setSelId] = useState<string>(rows[0]?.id ?? F.coachClients[0]!.id);
  const [cmdk, setCmdk] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const sel = F.coachClients.find((c) => c.id === selId) ?? F.coachClients[0]!;

  const flash = useCallback((t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 2200);
  }, []);

  // keyboard: J/K rows, [ ] previous/next client anywhere, ⌘K palette, M message
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdk((v) => !v);
        return;
      }
      const t = e.target as HTMLElement;
      if (cmdk || t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      const list = rows.length ? rows : F.coachClients;
      const i = Math.max(0, list.findIndex((c) => c.id === selId));
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); setSelId(list[Math.min(list.length - 1, i + 1)]!.id); emit("selection"); }
      if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); setSelId(list[Math.max(0, i - 1)]!.id); emit("selection"); }
      if (e.key === "]" || e.key === "[") {
        const all = F.coachClients;
        const ai = all.findIndex((c) => c.id === selId);
        setSelId(all[(ai + (e.key === "]" ? 1 : all.length - 1)) % all.length]!.id);
        emit("selection");
      }
      if (e.key === "m") flash(`Message to ${sel.name.split(" ")[0]} (opens composer)`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, selId, cmdk, emit, flash, sel.name]);

  return (
    <div className="cw">
      <aside className="rail" aria-label="Coach navigation">
        <div className="brand"><Wordmark height={24} /></div>
        {[
          ["Today", null, true], ["Clients", "38"], ["Check-ins", "7", false, true], ["Messages", "5", false, true], ["Programmes", null], ["Nutrition", null], ["Meal plans", null], ["Roadmaps", null], ["Library", null], ["Automations", null],
        ].map(([l, c, cur, hot]) => (
          <a key={l as string} href="#" className="nav-i" aria-current={cur ? "page" : undefined}>
            {l}{c && <span className={`c ${hot ? "hot" : ""}`}>{c}</span>}
          </a>
        ))}
        <div className="sp" />
        <div style={{ padding: "0 0 10px" }}><ThemeToggle /></div>
        <button className="search-hint" onClick={() => setCmdk(true)}>Search or jump to… <span className="kbd">⌘K</span></button>
      </aside>

      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Saturday 5 December</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Today</h1>
            <div className="sub">4 clients need you. 7 check-ins to review, about 22 minutes.</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Pressable className="btn btn-line" onClick={() => setCmdk(true)}>Assign programme</Pressable>
            <Pressable className="btn btn-accent" onClick={() => flash("Review mode: 7 check-ins queued")}>Start check-ins · 7</Pressable>
          </div>
        </div>

        <div className="cfacts">
          {[
            { v: F.coachCounts.active, k: "Active clients", cls: "" },
            { v: F.coachCounts.checkinsToReview, k: "Check-ins to review", cls: "accent", f: "checkin" as Filter },
            { v: F.coachCounts.attention, k: "Need attention", cls: "att", f: "attention" as Filter },
            { v: F.coachCounts.unread, k: "Unread messages", cls: "" },
            { v: F.coachCounts.prsThisWeek, k: "PRs this week", cls: "", f: "prs" as Filter },
            { v: F.coachCounts.phaseChanges, k: "Phase changes soon", cls: "" },
          ].map((x) => (
            <button key={x.k} onClick={() => { if (x.f) { setFilter(x.f); emit("selection"); } }}>
              <div className={`v num ${x.cls}`}><AnimatedNumber value={x.v} durationS={0.9} /></div>
              <div className="k">{x.k}</div>
            </button>
          ))}
        </div>

        <section className="tb" aria-label="Clients">
          <div className="tb-head">
            {FILTERS.map((f) => (
              <button key={f.id} className="filter" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); emit("selection"); }}>
                {f.label}<span className="n">{F.coachClients.filter(f.test).length}</span>
              </button>
            ))}
            <div className="keys"><span><span className="kbd">J</span> <span className="kbd">K</span> move</span><span><span className="kbd">[</span> <span className="kbd">]</span> switch client</span><span><span className="kbd">M</span> message</span></div>
          </div>
          <div className="tbl" role="table">
            <div className="tr th" role="row"><span>Client</span><span>Why</span><span>Phase</span><span>Adherence 14d</span><span>Weight 8w</span></div>
            <AnimatePresence initial={false}>
              {rows.map((c) => (
                <motion.div layout="position" key={c.id} role="row" className={`tr ${c.id === selId ? "sel" : ""}`} onClick={() => setSelId(c.id)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
                  <div className="who"><span className="av">{c.initials}</span><div style={{ minWidth: 0 }}><div className="nm">{c.name}</div><div className="tg">{c.tags.join(" · ")}</div></div></div>
                  <div className="why">{c.reason ?? whyFromFlags(c)}</div>
                  <div className="ph">{c.phase}<div className="w">wk {c.week}</div></div>
                  <div className="adh2"><Adh v={c.training} label="T" /><Adh v={c.nutrition} label="F" /></div>
                  <Spark data={c.weightTrend} />
                  <div className="acts"><button onClick={(e) => { e.stopPropagation(); flash(`Message to ${c.name.split(" ")[0]}`); }}>Msg</button><button onClick={(e) => { e.stopPropagation(); setSelId(c.id); }}>Open</button></div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </section>

        <section className="queue">
          <div className="qcol">
            <h3 className="d-s">Check-in queue</h3>
            {F.reviewQueue.map((q) => (
              <div className="qi" key={q.client}>
                <div><div className="n">{q.client}</div><div className="m">{q.submitted}{q.flags.length ? " · " + q.flags.join(" · ") : ""}</div></div>
                <span className="t-xs dim num">~{q.est}</span>
              </div>
            ))}
          </div>
          <div className="qcol">
            <h3 className="d-s">Scheduled changes</h3>
            {[
              ["Mon 7 Dec", "Priya Nair", "Peak week protocol starts (training + food)"],
              ["Mon 7 Dec", "Lewis Grant", "Programme v3 → v4: hack squat replaces leg press"],
              ["Mon 14 Dec", "Sophie Laird", "Carbs −10g training days"],
              ["Fri 18 Dec", "Hannah Bell", "Diet break ends, back to fat loss targets"],
            ].map(([d, n, w]) => [d!, n!, w!] as const).map(([d, n, w]) => (
              <div className="qi" key={n + w}><div><div className="n">{n}</div><div className="m">{w}</div></div><span className="t-xs dim">{d}</span></div>
            ))}
          </div>
        </section>
      </main>

      <ClientPanel key={sel.id} c={sel} onToast={flash} onPrev={() => { const a = F.coachClients; const i = a.findIndex((x) => x.id === sel.id); setSelId(a[(i + a.length - 1) % a.length]!.id); }} onNext={() => { const a = F.coachClients; const i = a.findIndex((x) => x.id === sel.id); setSelId(a[(i + 1) % a.length]!.id); }} />

      <AnimatePresence>{cmdk && <CommandPalette onClose={() => setCmdk(false)} onPick={(id, label) => { setCmdk(false); if (id.startsWith("c")) setSelId(id); else flash(label); }} />}</AnimatePresence>
      <AnimatePresence>{toast && <motion.div className="toast-c" initial={{ opacity: 0, y: 10, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, x: "-50%" }}>{toast}</motion.div>}</AnimatePresence>
    </div>
  );
}

function whyFromFlags(c: F.CoachClient) {
  const m: Record<F.Flag, string> = { checkin_due: "Check-in due", missed_sessions: "Missed sessions", weight_off_trend: "Weight off trend", low_sleep: "Low sleep", unread: "Unread message", new_pr: "New PR", onboarding: "Onboarding", phase_change: "Phase change soon" };
  return c.flags.map((f) => m[f]).join(" · ") || "On track";
}

function Adh({ v, label }: { v: number | null; label: string }) {
  const name = label === "T" ? "Training" : "Food";
  if (v == null) return <div className="adh dim" title={`${name} not tracked`}><span className="al">{label}</span><span className="t-xs">not tracked</span></div>;
  return (
    <div className="adh" title={`${name}: ${Math.round(v * 100)}% of prescribed`}>
      <span className="al">{label}</span>
      <span className="bar"><i className={v < 0.7 ? "low" : ""} style={{ width: `${v * 100}%` }} /></span>
      <span className="num" style={{ minWidth: 30, textAlign: "right" }}>{Math.round(v * 100)}%</span>
    </div>
  );
}

function Spark({ data }: { data: number[] }) {
  if (data.length < 2) return <div className="t-xs dim">No data yet</div>;
  const w = 84, h = 26, min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${h - 3 - ((d - min) / r) * (h - 6)}`).join(" ");
  const ch = Math.round((data[data.length - 1]! - data[0]!) * 10) / 10;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <svg width={w} height={h} aria-label={`8 week weight change ${ch} kg`}><polyline points={pts} fill="none" stroke="var(--muted)" strokeWidth={1.5} /></svg>
    </div>
  );
}

/* deterministic pseudo-random for synthetic daily weights */
function rng(seed: number) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

function dailyFrom(c: F.CoachClient) {
  const r = rng(c.id.charCodeAt(1) * 97 + c.name.length);
  const days: (number | null)[] = [];
  c.weightTrend.forEach((wk, wi) => {
    for (let d = 0; d < 7; d++) {
      const gap = (wi === 5 && d >= 2 && d <= 4) || r() < 0.08; // a real-life gap: three days missed in week 6
      days.push(gap ? null : Math.round((wk + (r() - 0.5) * 1.4) * 10) / 10);
    }
  });
  const avg = days.map((_, i) => {
    const win = days.slice(Math.max(0, i - 6), i + 1).filter((x): x is number => x != null);
    return win.length >= 4 ? win.reduce((a, b) => a + b, 0) / win.length : null; // need 4 of 7 days to show an average
  });
  return { days, avg };
}

function WeightChart({ c }: { c: F.CoachClient }) {
  const { days, avg } = useMemo(() => dailyFrom(c), [c]);
  if (!c.weightTrend.length) return <div className="t-s dim">No weigh-ins yet.</div>;
  const W = 356, H = 130, pad = 6, gutter = 30;
  const vals = days.filter((x): x is number => x != null);
  const min = Math.floor(Math.min(...vals) - 0.3), max = Math.ceil(Math.max(...vals) + 0.3);
  const x = (i: number) => gutter + (i / (days.length - 1)) * (W - gutter - pad);
  const y = (v: number) => H - 14 - ((v - min) / (max - min)) * (H - 28);
  const segs: string[] = []; let cur = "";
  avg.forEach((v, i) => { if (v == null) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
  if (cur) segs.push(cur);
  const missing = days.filter((d) => d == null).length;
  const firstAvg = avg.find((v) => v != null)!, lastAvg = [...avg].reverse().find((v) => v != null)!;
  const weekly = Math.round(((lastAvg - firstAvg) / 8) * 100) / 100;
  return (
    <div>
      <svg width={W} height={H} role="img" aria-label={`Weight, 8 weeks. 7 day average ${lastAvg.toFixed(1)} kg.`}>
        {[min, (min + max) / 2, max].map((g) => (
          <g key={g}><line x1={gutter} x2={W} y1={y(g)} y2={y(g)} stroke="var(--line-2)" /><text x={gutter - 6} y={y(g) + 3} textAnchor="end" fontSize="10" fill="var(--dim)">{g.toFixed(1)}</text></g>
        ))}
        {days.map((d, i) => d == null ? <line key={i} x1={x(i)} x2={x(i)} y1={H - 12} y2={H - 6} stroke="var(--attention)" strokeWidth={1.5} /> : <circle key={i} cx={x(i)} cy={y(d)} r={1.8} fill="var(--dim)" />)}
        {segs.map((s, i) => <motion.path key={i} d={s} fill="none" stroke="var(--accent)" strokeWidth={2.2} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />)}
      </svg>
      <div className="chart-cap">
        <span><b style={{ color: "var(--accent-ink)" }}>—</b> 7-day avg · <span className="num">{lastAvg.toFixed(1)}kg</span></span>
        <span className="num">{weekly >= 0 ? "+" : ""}{weekly}kg/wk</span>
        <span style={{ color: missing ? "var(--attention)" : undefined }}>{missing} days missing</span>
      </div>
    </div>
  );
}

function ClientPanel({ c, onPrev, onNext, onToast }: { c: F.CoachClient; onPrev: () => void; onNext: () => void; onToast: (t: string) => void }) {
  const { emit } = useFeedback();
  const base = F.nutrition;
  const [draft, setDraft] = useState<DayTypeTarget[]>(base);
  const changed = draft.some((d, i) => d.carbsG !== base[i]!.carbsG);
  const before = weeklySummary(base), after = weeklySummary(draft);
  const step = (i: number, dir: 1 | -1) => { emit("selection"); setDraft((p) => p.map((d, j) => (j === i ? adjustCarbs(d, dir) : d))); };
  return (
    <aside className="panel" aria-label={`${c.name} quick view`}>
      <div className="pn-h">
        <div className="pn-nav">
          <button onClick={onPrev} className="kb"><span className="kbd">[</span> Prev</button>
          <span>Quick view</span>
          <button onClick={onNext} className="kb">Next <span className="kbd">]</span></button>
        </div>
        <div className="pn-name"><h2 className="d-l" style={{ margin: 0 }}>{c.name}</h2><span className={`chip ${c.status === "active" ? "calm" : c.status === "onboarding" ? "accent" : ""}`}>{c.status}</span></div>
        <div className="pn-meta">{c.phase} · week {c.week} · last check-in {c.lastCheckIn}</div>
      </div>
      <div className="pn-sec"><span className="label">Bodyweight · 8 weeks</span><WeightChart c={c} /></div>
      <div className="pn-sec">
        <span className="label">Nutrition prescription · carbs in 5g steps</span>
        {draft.map((d, i) => (
          <div className="mac" key={d.id}>
            <div><div className="dt">{d.label} · {d.daysPerWeek}×/wk</div><div className="mx num">P {d.proteinG} · F {d.fatG} · <b style={{ color: "var(--ink)" }}><AnimatedNumber value={kcal(d)} durationS={0.35} /></b> kcal</div></div>
            <div><div className="stepper" aria-label={`${d.label} carbs`}>
              <button onClick={() => step(i, -1)} aria-label="Carbs minus 5 grams">−</button>
              <span className={`sv num ${d.carbsG !== base[i]!.carbsG ? "changed" : ""}`}>{d.carbsG}</span>
              <button onClick={() => step(i, 1)} aria-label="Carbs plus 5 grams">+</button>
            </div></div>
          </div>
        ))}
        <div className="wk-sum">
          <div><div className="v num"><AnimatedNumber value={after.averageDailyKcal} durationS={0.35} /></div><div className="k">avg kcal / day</div></div>
          <div><div className="v num"><AnimatedNumber value={after.weeklyKcal} durationS={0.35} /></div><div className="k">kcal / week</div></div>
        </div>
        <AnimatePresence>
          {changed && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring.snap} style={{ overflow: "hidden" }}>
              <div className="diff">
                {draft.map((d, i) => { const df = diffTargets(base[i]!, d); return df.carbsG ? <div className="dr" key={d.id}><span>{d.label}</span><b>{base[i]!.carbsG}g → {d.carbsG}g C ({df.kcal > 0 ? "+" : ""}{df.kcal} kcal)</b></div> : null; })}
                <div className="dr"><span>Weekly</span><b>{after.weeklyKcal - before.weeklyKcal > 0 ? "+" : ""}{(after.weeklyKcal - before.weeklyKcal).toLocaleString("en-GB")} kcal</b></div>
              </div>
              <div className="pn-actions">
                <Pressable className="btn btn-accent" style={{ flex: 1 }} onClick={() => { emit("success"); onToast(`Scheduled for Mon 7 Dec. ${c.name.split(" ")[0]} will see it then.`); }}>Publish from Monday</Pressable>
                <Pressable className="btn btn-line" onClick={() => setDraft(base)}>Discard</Pressable>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="pn-sec">
        <span className="label">Recent</span>
        {[["Sat", "Check-in submitted · hunger 6/10, sleep 7.1h"], ["Fri", "Lower 2 · 2 PRs · hack squat 140×8"], ["Thu", "Message: “Can I swap leg ext for sissy squats?”"], ["Mon", "Week 6 started · Growth block 2"]].map(([t, x]) => (
          <div className="tl" key={x}><span className="t">{t}</span><span>{x}</span></div>
        ))}
      </div>
    </aside>
  );
}

function CommandPalette({ onClose, onPick }: { onClose: () => void; onPick: (id: string, label: string) => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const items = useMemo(() => {
    const all = [
      ...F.coachClients.map((c) => ({ id: c.id, group: "Clients", label: c.name, hint: `${c.phase} · wk ${c.week}` })),
      { id: "a1", group: "Actions", label: "Assign programme…", hint: "A" },
      { id: "a2", group: "Actions", label: "Adjust macros…", hint: "N" },
      { id: "a3", group: "Actions", label: "New check-in template", hint: "" },
      { id: "p1", group: "Programmes", label: "Upper / Lower · 4 day · Growth", hint: "v4 · 14 clients" },
      { id: "p2", group: "Programmes", label: "Full Body · 3 day · Busy weeks", hint: "v2 · 6 clients" },
      { id: "e1", group: "Exercises", label: "Incline Smith Press", hint: "Chest · Smith" },
      { id: "e2", group: "Exercises", label: "Hack Squat", hint: "Quads · Plate loaded" },
      { id: "m1", group: "Meals", label: "Chicken burrito bowl", hint: "612 kcal · 48P" },
    ];
    const t = q.trim().toLowerCase();
    return t ? all.filter((x) => x.label.toLowerCase().includes(t) || x.group.toLowerCase().includes(t)) : all.slice(0, 9);
  }, [q]);
  useEffect(() => setI(0), [q]);
  const groups = [...new Set(items.map((x) => x.group))];
  return (
    <motion.div className="cmdk-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} onClick={onClose}>
      <motion.div className="cmdk" role="dialog" aria-label="Command palette" initial={{ y: -8, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: -6, scale: 0.98 }} transition={spring.snap} onClick={(e) => e.stopPropagation()}>
        <input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client, programme, exercise or action" aria-label="Search"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((v) => Math.min(items.length - 1, v + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setI((v) => Math.max(0, v - 1)); }
            if (e.key === "Enter" && items[i]) onPick(items[i]!.id, items[i]!.label);
            if (e.key === "Escape") onClose();
          }} />
        <div style={{ maxHeight: 420, overflow: "auto" }}>
          {groups.map((g) => (
            <div className="grp" key={g}>
              <div className="gl">{g}</div>
              {items.filter((x) => x.group === g).map((x) => {
                const idx = items.indexOf(x);
                return <button key={x.id} className={`it ${idx === i ? "on" : ""}`} onMouseEnter={() => setI(idx)} onClick={() => onPick(x.id, x.label)}>{x.label}<span className="hint">{x.hint}</span></button>;
              })}
            </div>
          ))}
          {items.length === 0 && <div className="it dim">Nothing matches “{q}”</div>}
        </div>
        <div className="foot"><span><span className="kbd">↑</span> <span className="kbd">↓</span> move</span><span><span className="kbd">↵</span> open</span><span><span className="kbd">esc</span> close</span></div>
      </motion.div>
    </motion.div>
  );
}
