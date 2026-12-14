"use client";

import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { fmtDate } from "@/lib/dates";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import "./coach.css";
import "@/components/client/checkin.css";
import "./setup.css";
import "@/components/client/daily.css";
import { CoachRail } from "./CoachRail";
import { CopyToTiers } from "./CopyToTiers";
import { allDrafts, publishAllDrafts, type PlanKind } from "@/domain/coaching/copy-plans";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { QuestionField } from "@/components/checkin/QuestionField";
import { spring } from "@/lib/motion/tokens";
import type { CheckinAnswer } from "@/lib/offline/db";
import { diffDaily, dailyProblems, discardDailyDraft, EMPTY_DAILY, MAX_DAILY, publishDaily, setDailyDraft } from "@/domain/coaching/daily-questions";
import {
  addTier, assignTier, blankHabit, blankQuestion, changeKind, checkinProblems, clientsInTier, dailyOf, DAY_LONG, DAY_SHORT, daysLabel,
  diffCheckin, diffHabits, diffIsEmpty, EMPTY_CHECKIN, habitProblems, MAX_HABITS, moveItem, newId, publishCheckin, publishHabits,
  PublishError, questionCount, removeTier, renameTier, setCheckinDraft, setHabitsDraft, weekdayOf, working,
  type CheckinSection, type CheckinTemplate, type CoachSetup as Setup, type DailyQuestions, type Diff, type HabitDef, type Question, type QuestionKind,
} from "@/domain/coaching/plans";
/** Sample numbers for the preview of prefilled questions (the real ones come from each client's week). */
const PREVIEW_WEEK = { weight_avg: 82.1, steps_avg: 8740 } as const;

const KIND_LABEL: Record<QuestionKind, string> = { number: "Number", scale: "1 to 10", choice: "Pick one", text: "Written" };
const KINDS: QuestionKind[] = ["number", "scale", "choice", "text"];
const NamesCtx = createContext<(id: string) => string>((id) => id);

/** Demo mode: the setup lives in this browser (the prototype's store), passed in by the demo page. */
export interface DemoSetupProps {
  store: readonly [Setup, (next: Setup | ((s: Setup) => Setup)) => void, boolean];
  nameOf: (id: string) => string;
  reset: () => void;
}
const NO_STORE = [{ tiers: [], plans: {}, clientTier: {} } as Setup, () => {}, false] as const;

/** Live mode: the setup comes from Postgres and every change is saved there (a moment after you stop typing). */
export interface LiveSetupProps {
  initial: Setup;
  names: Record<string, string>;
  save: (s: Setup) => Promise<{ ok: true; idMap: Record<string, string> } | { ok: false; error: string }>;
  rail: ReactNode;
  /** more for the page header, e.g. a link to the Initial Q&A */
  extra?: ReactNode;
  /** how many clients on these tiers have their own changes that wouldn't be on this version */
  staleCount?: (kind: Tab, tierIds: string[], body: unknown) => Promise<number>;
}

function useLiveSetup(live: LiveSetupProps | undefined, onSaved: (msg: string) => void, remap: (m: Record<string, string>) => void) {
  const [state, setState] = useState<Setup>(() => live?.initial ?? ({ tiers: [], plans: {}, clientTier: {} } as Setup));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(state);
  const saving = useRef(false);
  const flush = useCallback(async () => {
    if (!live || saving.current) return;
    saving.current = true;
    const sent = latest.current;
    try {
      const r = await live.save(sent);
      if (!r.ok) { onSaved(r.error); return; }
      const changed = Object.entries(r.idMap).filter(([a, b]) => a !== b);
      if (changed.length) {
        const m = Object.fromEntries(changed);
        const fix = (id: string) => m[id] ?? id;
        setState((s) => {
          const next = { ...s, tiers: s.tiers.map((t) => ({ ...t, id: fix(t.id) })), plans: Object.fromEntries(Object.entries(s.plans).map(([k, v]) => [fix(k), v])), clientTier: Object.fromEntries(Object.entries(s.clientTier).map(([k, v]) => [k, fix(v)])) };
          latest.current = next;
          return next;
        });
        remap(m);
      }
    } finally {
      saving.current = false;
    }
  }, [live, onSaved, remap]);
  const update = useCallback((next: Setup | ((s: Setup) => Setup)) => {
    setState((s) => {
      const v = typeof next === "function" ? (next as (s: Setup) => Setup)(s) : next;
      latest.current = v;
      return v;
    });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }, [flush]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);
  return [state, update, true] as const;
}


type Tab = "checkin" | "habits" | "daily";
const TAB_NAME: Record<Tab, string> = { checkin: "Weekly check-in", habits: "Daily habits", daily: "Daily questions" };
const KIND_WORD: Record<PlanKind, string> = { checkin: "check-in", habits: "habits", daily: "daily questions" };
const draftLine = (d: { tierId: string }[]) => {
  const tiers = new Set(d.map((x) => x.tierId)).size;
  return `${d.length} unpublished change${d.length === 1 ? "" : "s"} across ${tiers} tier${tiers === 1 ? "" : "s"}. Nobody gets ${d.length === 1 ? "it" : "them"} until you publish.`;
};

export function CoachSetup({ live: liveMode, demo }: { live?: LiveSetupProps; demo?: DemoSetupProps }) {
  const live = liveMode;
  const { emit } = useFeedback();
  const [toast, setToast] = useState<string | null>(null);
  const flash = useCallback((t: string) => { setToast(t); setTimeout(() => setToast(null), 2600); }, []);
  const demoStore = demo?.store ?? NO_STORE;
  const [tierId, setTierId] = useState(live?.initial.tiers[0]?.id ?? demoStore[0].tiers[0]?.id ?? "");
  const remap = useCallback((m: Record<string, string>) => setTierId((t) => m[t] ?? t), []);
  const liveStore = useLiveSetup(live, flash, remap);
  const [setup, update, hydrated] = live ? liveStore : demoStore;
  const nameOf = live ? (id: string) => live.names[id] ?? "Client" : (demo?.nameOf ?? ((id: string) => id));
  const Rail = live ? live.rail : <CoachRail current="setup" />;
  const [tab, setTab] = useState<Tab>("checkin");
  const [openQ, setOpenQ] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  useDismiss(confirm, () => setConfirm(false));
  const [confirmAll, setConfirmAll] = useState(false);
  useDismiss(confirmAll, () => setConfirmAll(false));
  const [adding, setAdding] = useState(false);

  const tier = setup.tiers.find((t) => t.id === tierId) ?? setup.tiers[0];
  if (!hydrated || !tier) return <div className="cw cs">{Rail}<main className="main" /></div>;
  const plan = setup.plans[tier.id]!;
  const clients = clientsInTier(setup, tier.id);


  const ck = working(plan.checkin, EMPTY_CHECKIN);
  const hb = working(plan.habits, [] as HabitDef[]);
  const dq = dailyOf(plan);
  const dl = working(dq, EMPTY_DAILY);
  const editCk = (fn: (t: CheckinTemplate) => CheckinTemplate) => update((s) => setCheckinDraft(s, tier.id, fn(structuredClone(working(s.plans[tier.id]!.checkin, EMPTY_CHECKIN)))));
  const editHb = (fn: (h: HabitDef[]) => HabitDef[]) => update((s) => setHabitsDraft(s, tier.id, fn(structuredClone(working(s.plans[tier.id]!.habits, [] as HabitDef[])))));
  const editDl = (fn: (d: DailyQuestions) => DailyQuestions) => update((s) => setDailyDraft(s, tier.id, fn(structuredClone(working(dailyOf(s.plans[tier.id]), EMPTY_DAILY)))));

  const isDraft = tab === "checkin" ? !!plan.checkin.draft : tab === "habits" ? !!plan.habits.draft : !!dq.draft;
  const livePub = tab === "checkin" ? plan.checkin.published : tab === "habits" ? plan.habits.published : dq.published;
  const problems = tab === "checkin" ? checkinProblems(ck) : tab === "habits" ? habitProblems(hb) : dailyProblems(dl);
  const diff: Diff = tab === "checkin" ? diffCheckin(plan.checkin.published?.body ?? null, ck) : tab === "habits" ? diffHabits(plan.habits.published?.body ?? null, hb) : diffDaily(dq.published?.body ?? null, dl);

  const publish = () => {
    try {
      const now = new Date().toISOString();
      update((s) => (tab === "checkin" ? publishCheckin(s, tier.id, now) : tab === "habits" ? publishHabits(s, tier.id, now) : publishDaily(s, tier.id, now)));
      emit("success");
      setConfirm(false);
      flash(`${tier.name} ${tab === "checkin" ? "check-in" : tab === "habits" ? "habits" : "daily questions"} published to ${clients.length} client${clients.length === 1 ? "" : "s"}`);
    } catch (e) {
      emit("warning");
      if (e instanceof PublishError) flash(e.problems[0]!);
    }
  };

  // every tier's unpublished changes, for "Publish all changes"
  const drafts = allDrafts(setup);
  const ready = drafts.filter((d) => !d.problem);
  const publishAll = () => {
    const now = new Date().toISOString();
    // the same pure step on what's on screen, for the message; the store applies it to its latest copy
    const r = publishAllDrafts(setup, now);
    update((s) => publishAllDrafts(s, now).setup);
    emit(r.skipped.length ? "warning" : "success");
    setConfirmAll(false);
    const nameOf = (id: string) => setup.tiers.find((t) => t.id === id)?.name ?? "A tier";
    flash(r.skipped.length
      ? `Published ${r.published.length}. ${nameOf(r.skipped[0]!.tierId)} ${KIND_WORD[r.skipped[0]!.kind]} still needs sorting: ${r.skipped[0]!.problem}`
      : `All changes published (${r.published.length})`);
  };

  const discard = () => {
    update((s) => (tab === "daily" ? discardDailyDraft(s, tier.id) : { ...s, plans: { ...s.plans, [tier.id]: { ...s.plans[tier.id]!, [tab]: { ...s.plans[tier.id]![tab], draft: null } } } }));
    emit("selection");
    flash("Changes thrown away. Back to what's live.");
  };

  return (
    <NamesCtx.Provider value={nameOf}>
    <div className="cw cs">
      {Rail}

      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Setup</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Questions &amp; habits</h1>
            <div className="sub">What each tier gets asked every week, and ticks off and answers every day. Nothing changes for a client until you publish.</div>
          </div>
          {!live && <button className="btn btn-ghost t-xs" onClick={() => { demo?.reset(); flash("Demo setup reset"); }}>Reset demo</button>}
          {live?.extra}
        </div>

        {drafts.length > 0 && (
          <div className="cs-allbar" aria-live="polite">
            <span>{draftLine(drafts)}</span>
            <Pressable className="btn btn-line btn-sm" feedback="selection" onClick={() => setConfirmAll(true)}>Publish all changes</Pressable>
          </div>
        )}

        <Tiers setup={setup} current={tier.id} onPick={(id) => { setTierId(id); setOpenQ(null); emit("selection"); }} adding={adding} setAdding={setAdding}
          onAdd={(name, from) => { const r = addTier(setup, name, from || undefined); update(r.setup); setTierId(r.tierId); setAdding(false); emit("confirm"); flash(`${name} added. Write its questions, then publish.`); }} />

        <section className="cs-tier">
          <div className="cs-tier-head">
            <input className="cs-tier-name" value={tier.name} aria-label="Tier name" onChange={(e) => update((s) => renameTier(s, tier.id, e.target.value))} />
            <input className="cs-tier-blurb" value={tier.blurb} placeholder="Who's this tier for? (only you see this)" aria-label="Who this tier is for" onChange={(e) => update((s) => renameTier(s, tier.id, s.tiers.find((t) => t.id === tier.id)!.name, e.target.value))} />
            {clients.length === 0 && setup.tiers.length > 1 && (
              <button className="btn btn-ghost t-xs" onClick={() => { update((s) => removeTier(s, tier.id)); setTierId(setup.tiers.find((t) => t.id !== tier.id)!.id); flash(`${tier.name} deleted`); }}>Delete tier</button>
            )}
          </div>
          <ClientList ids={clients} setup={setup} tierId={tier.id} onMove={(cid, to) => { update((s) => assignTier(s, cid, to)); emit("confirm"); flash(`${nameOf(cid).split(" ")[0]} moved to ${setup.tiers.find((t) => t.id === to)!.name}. They'll get its questions from their next check-in.`); }} />
        </section>

        <div className="cs-tabs" role="tablist">
          {(["checkin", "habits", "daily"] as Tab[]).map((t) => {
            const v = t === "checkin" ? plan.checkin : t === "habits" ? plan.habits : dq;
            return (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setOpenQ(null); emit("selection"); }}>
                {TAB_NAME[t]}
                <span className="cs-v">{v.published ? `v${v.published.version}` : "not live"}{v.draft ? " · edited" : ""}</span>
              </button>
            );
          })}
        </div>

        <div className={`cs-status ${isDraft ? "draft" : ""}`} aria-live="polite">
          {isDraft ? (
            <>
              <span><b>Not published.</b> {livePub ? `Clients still get v${livePub.version} from ${fmtDate(livePub.publishedAt)}.` : "Nobody on this tier gets anything until you publish."}</span>
              <button className="btn btn-ghost" onClick={discard}>Throw away changes</button>
              <Pressable className="btn btn-accent" feedback="selection" onClick={() => setConfirm(true)}>Publish to {clients.length} client{clients.length === 1 ? "" : "s"}</Pressable>
            </>
          ) : livePub ? (
            <span>Live for {clients.length} client{clients.length === 1 ? "" : "s"} · v{livePub.version}, published {fmtDate(livePub.publishedAt)}. Edit anything below and it saves as a draft.</span>
          ) : (
            <span>Nothing written yet.</span>
          )}
        </div>

        <CopyToTiers kind={tab} setup={setup} fromTier={tier.id} update={update} flash={flash} staleCount={live?.staleCount} />

        {tab === "checkin" ? (
          <CheckinEditor t={ck} edit={editCk} openQ={openQ} setOpenQ={setOpenQ} emit={emit} />
        ) : tab === "habits" ? (
          <HabitsEditor hs={hb} edit={editHb} emit={emit} />
        ) : (
          <DailyEditor d={dl} edit={editDl} openQ={openQ} setOpenQ={setOpenQ} emit={emit} />
        )}
      </main>

      <aside className="cs-preview" aria-label="Client preview">
        <div className="label" style={{ marginBottom: 10 }}>What {tier.name} clients see</div>
        <div className="cs-phone">
          {tab === "checkin" ? <CheckinPreview t={ck} key={`${tier.id}-${questionCount(ck)}`} /> : tab === "habits" ? <HabitsPreview hs={hb} /> : <DailyPreview d={dl} key={`${tier.id}-${dl.questions.length}`} />}
        </div>
        <p className="t-xs dim" style={{ marginTop: 10 }}>This is your draft. Tap around, nothing is saved from here.</p>
      </aside>

      <AnimatePresence>
        {confirm && (
          <>
            <motion.div className="cs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirm(false)} />
            <motion.div className="cs-modal" role="dialog" aria-modal="true" aria-label="Publish changes" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={spring.snap}>
              <CloseX onClose={() => setConfirm(false)} />
              <div className="label accent">{tier.name} · {TAB_NAME[tab].toLowerCase()}</div>
              <h2 className="d-m" style={{ margin: "6px 0 14px" }}>Publish v{(livePub?.version ?? 0) + 1}?</h2>
              {problems.length > 0 ? (
                <>
                  <p className="t-s" style={{ color: "var(--attention)", margin: "0 0 8px" }}>Sort these first:</p>
                  <ul className="cs-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                </>
              ) : (
                <>
                  <DiffList d={diff} />
                  <p className="t-s muted" style={{ margin: "14px 0 0" }}>
                    {tab === "checkin"
                      ? `${clients.length} client${clients.length === 1 ? "" : "s"} get this from their next check-in. If someone's already started this week's, they finish it on the old questions.`
                      : tab === "habits"
                        ? `${clients.length} client${clients.length === 1 ? "" : "s"} see the new habits next time they open Today. Ticks already made stay.`
                        : dl.questions.length === 0
                          ? `Nobody on ${tier.name} gets daily questions after this. Answers already given stay on their page.`
                          : `${clients.length} client${clients.length === 1 ? "" : "s"} see these on Today straight away. Answers to questions you've kept carry over.`}
                  </p>
                </>
              )}
              <div className="cs-modal-go">
                <button className="btn btn-line" onClick={() => setConfirm(false)}>Back</button>
                <Pressable className="btn btn-accent" feedback={null} onClick={publish} disabled={problems.length > 0}>Publish</Pressable>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmAll && (
          <>
            <motion.div className="cs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirmAll(false)} />
            <motion.div className="cs-modal" role="dialog" aria-modal="true" aria-label="Publish all changes" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={spring.snap}>
              <CloseX onClose={() => setConfirmAll(false)} />
              <div className="label accent">Every tier</div>
              <h2 className="d-m" style={{ margin: "6px 0 14px" }}>Publish all changes?</h2>
              <ul className="cs-all">
                {drafts.map((d) => (
                  <li key={`${d.tierId}-${d.kind}`}>
                    <b>{d.name || "Untitled tier"}</b> · {TAB_NAME[d.kind].toLowerCase()} · {d.clients} client{d.clients === 1 ? "" : "s"}
                    {d.problem && <span className="cs-all-p">Stays a draft: {d.problem}</span>}
                  </li>
                ))}
              </ul>
              <p className="t-s muted" style={{ margin: "14px 0 0" }}>Check-in changes reach each client from their next check-in. Habits and daily questions show on Today straight away. Ticks and answers already given stay.</p>
              <div className="cs-modal-go">
                <button className="btn btn-line" onClick={() => setConfirmAll(false)}>Back</button>
                <Pressable className="btn btn-accent" feedback={null} onClick={publishAll} disabled={ready.length === 0}>Publish {ready.length === drafts.length ? "all" : ready.length}</Pressable>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>
        )}
      </AnimatePresence>
    </div>
    </NamesCtx.Provider>
  );
}

/* ------------------------------ tiers ------------------------------ */

function Tiers({ setup, current, onPick, adding, setAdding, onAdd }: {
  setup: Setup; current: string; onPick: (id: string) => void; adding: boolean; setAdding: (v: boolean) => void; onAdd: (name: string, from: string) => void;
}) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState(setup.tiers.at(-1)?.id ?? "");
  return (
    <div className="cs-tiers" role="tablist" aria-label="Tiers">
      {setup.tiers.map((t) => {
        const n = clientsInTier(setup, t.id).length;
        const p = setup.plans[t.id]!;
        const edited = !!(p.checkin.draft || p.habits.draft || dailyOf(p).draft);
        const daily = dailyOf(p).published?.body.questions.length ?? 0;
        return (
          <button key={t.id} role="tab" aria-selected={t.id === current} className="cs-tierbtn" onClick={() => onPick(t.id)}>
            <span className="tn">{t.name || "Untitled tier"}{edited && <span className="dot" aria-label="unpublished changes" />}</span>
            <span className="tc">{n} client{n === 1 ? "" : "s"} · {p.checkin.published ? questionCount(p.checkin.published.body) : 0} questions · {p.habits.published?.body.length ?? 0} habits{daily ? ` · ${daily} daily` : ""}</span>
          </button>
        );
      })}
      {adding ? (
        <form className="cs-newtier" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onAdd(name.trim(), from); setName(""); } }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Comp prep" aria-label="New tier name" />
          <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Start from">
            <option value="">Start blank</option>
            {setup.tiers.map((t) => <option key={t.id} value={t.id}>Copy {t.name}</option>)}
          </select>
          <button className="btn btn-accent" type="submit" disabled={!name.trim()}>Add</button>
          <button className="btn btn-ghost" type="button" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      ) : (
        <button className="cs-tierbtn add" onClick={() => setAdding(true)}>+ New tier</button>
      )}
    </div>
  );
}

function ClientList({ ids, setup, tierId, onMove }: { ids: string[]; setup: Setup; tierId: string; onMove: (cid: string, to: string) => void }) {
  const nameOf = useContext(NamesCtx);
  if (ids.length === 0) return <p className="t-xs dim" style={{ margin: "8px 0 0" }}>No clients on this tier yet. Move someone here from another tier.</p>;
  return (
    <div className="cs-clients">
      {ids.map((id) => (
        <label key={id} className="cs-client">
          <span>{nameOf(id)}</span>
          <select value={tierId} onChange={(e) => onMove(id, e.target.value)} aria-label={`Move ${nameOf(id)} to another tier`}>
            {setup.tiers.map((t) => <option key={t.id} value={t.id}>{t.id === tierId ? t.name : `Move to ${t.name}`}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

/* ------------------------------ check-in editor ------------------------------ */

function CheckinEditor({ t, edit, openQ, setOpenQ, emit }: {
  t: CheckinTemplate; edit: (fn: (t: CheckinTemplate) => CheckinTemplate) => void; openQ: string | null; setOpenQ: (id: string | null) => void; emit: (k: "selection" | "confirm") => void;
}) {
  return (
    <div className="cs-editor">
      <div className="cs-row2">
        <label className="cs-field"><span>Name clients see</span><input value={t.title} onChange={(e) => edit((x) => ({ ...x, title: e.target.value }))} /></label>
        <label className="cs-field"><span>Due every</span>
          <select value={t.dueDay} onChange={(e) => edit((x) => ({ ...x, dueDay: Number(e.target.value) }))}>
            {DAY_LONG.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </select>
        </label>
      </div>

      <QuestionSections sections={t.sections} edit={(fn) => edit((x) => ({ ...x, sections: fn(x.sections) }))} openQ={openQ} setOpenQ={setOpenQ} emit={emit} />

      <section className="cs-sec">
        <div className="cs-sec-head"><span className="cs-sec-title static">Photos</span></div>
        <div className="cs-photos">
          {[{ id: "front", label: "Front" }, { id: "side", label: "Side" }, { id: "back", label: "Back" }].map((sl) => {
            const on = t.photos.slots.some((x) => x.id === sl.id);
            return (
              <label key={sl.id} className="cs-check">
                <input type="checkbox" checked={on} onChange={() => edit((x) => ({ ...x, photos: { ...x.photos, slots: on ? x.photos.slots.filter((y) => y.id !== sl.id) : [...x.photos.slots, sl].sort((a, b) => ["front", "side", "back"].indexOf(a.id) - ["front", "side", "back"].indexOf(b.id)) } }))} />
                {sl.label} photo
              </label>
            );
          })}
          <label className="cs-field inline"><span>Other images allowed</span>
            <input type="number" min={0} max={12} value={t.photos.extras} onChange={(e) => edit((x) => ({ ...x, photos: { ...x.photos, extras: Math.max(0, Math.min(12, Number(e.target.value) || 0)) } }))} />
          </label>
        </div>
        <p className="t-xs dim" style={{ margin: "8px 0 0" }}>Photos are always optional for the client, and never end up in anything they share.</p>
      </section>
    </div>
  );
}

/**
 * Sections of questions, as Rhys edits them. The tier check-in, the Initial Q&A and the questions
 * just for one client all use this, so they work the same. `single` is one fixed section (no
 * moving, deleting or adding sections); `start` numbers the questions on from an earlier list.
 */
export function QuestionSections({ sections, edit, openQ, setOpenQ, emit, single = false, start = 0, maxQuestions, flat = false }: {
  sections: CheckinSection[]; edit: (fn: (s: CheckinSection[]) => CheckinSection[]) => void; openQ: string | null; setOpenQ: (id: string | null) => void;
  emit: (k: "selection" | "confirm") => void; single?: boolean; start?: number; maxQuestions?: number;
  /** one list with no section title or intro, and nothing marked "must answer" (daily questions) */
  flat?: boolean;
}) {
  const setQ = (si: number, qi: number, q: Question) => edit((x) => { x[si]!.questions[qi] = q; return x; });
  const addQ = (si: number, kind: QuestionKind) => {
    const q = blankQuestion(kind);
    edit((x) => { x[si]!.questions.push(q); return x; });
    setOpenQ(q.id);
    emit("confirm");
  };
  const full = maxQuestions != null && sections.reduce((n, s) => n + s.questions.length, 0) >= maxQuestions;
  let n = start;
  return (
    <>
      {sections.map((s, si) => (
        <section key={s.id} className="cs-sec">
          {!flat && <>
          <div className="cs-sec-head">
            <input className="cs-sec-title" value={s.title} placeholder="Section title" aria-label="Section title" onChange={(e) => edit((x) => { x[si]!.title = e.target.value; return x; })} />
            {!single && (
              <div className="cs-acts">
                <button onClick={() => edit((x) => moveItem(x, si, si - 1))} disabled={si === 0} aria-label={`Move ${s.title} up`}>↑</button>
                <button onClick={() => edit((x) => moveItem(x, si, si + 1))} disabled={si === sections.length - 1} aria-label={`Move ${s.title} down`}>↓</button>
                <button onClick={() => edit((x) => x.filter((_, i) => i !== si))} aria-label={`Delete section ${s.title}`}>Delete</button>
              </div>
            )}
          </div>
          <input className="cs-sec-intro" value={s.intro ?? ""} placeholder="A line under the title (optional)" aria-label="Section intro" onChange={(e) => edit((x) => { x[si]!.intro = e.target.value; return x; })} />
          </>}

          <ol className="cs-qs">
            {s.questions.map((q, qi) => {
              n += 1;
              const open = openQ === q.id;
              return (
                <li key={q.id} className={`cs-q ${open ? "open" : ""}`}>
                  <div className="cs-q-row">
                    <span className="cs-n num">{n}</span>
                    <button className="cs-q-label" onClick={() => { setOpenQ(open ? null : q.id); emit("selection"); }} aria-expanded={open}>
                      {q.label || <span className="dim">Untitled question</span>}
                    </button>
                    <span className="cs-tag">{KIND_LABEL[q.kind]}</span>
                    {q.required && !flat && <span className="cs-tag req">Must answer</span>}
                    <div className="cs-acts">
                      <button onClick={() => edit((x) => { x[si]!.questions = moveItem(x[si]!.questions, qi, qi - 1); return x; })} disabled={qi === 0} aria-label={`Move "${q.label}" up`}>↑</button>
                      <button onClick={() => edit((x) => { x[si]!.questions = moveItem(x[si]!.questions, qi, qi + 1); return x; })} disabled={qi === s.questions.length - 1} aria-label={`Move "${q.label}" down`}>↓</button>
                      <button onClick={() => edit((x) => { x[si]!.questions.splice(qi, 1); return x; })} aria-label={`Delete "${q.label}"`}>✕</button>
                    </div>
                  </div>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring.snap} style={{ overflow: "hidden" }}>
                        <QuestionEditor q={q} onChange={(nq) => setQ(si, qi, nq)} daily={flat} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>
          <div className="cs-addq">
            <span className="t-xs muted">Add a question:</span>
            {KINDS.map((k) => <button key={k} disabled={full} onClick={() => addQ(si, k)}>+ {KIND_LABEL[k]}</button>)}
          </div>
        </section>
      ))}

      {!single && !flat && <button className="cs-addsec" onClick={() => { edit((x) => [...x, { id: newId("s"), title: "", questions: [] }]); emit("confirm"); }}>+ Add a section</button>}
    </>
  );
}

export function QuestionEditor({ q, onChange, daily = false }: { q: Question; onChange: (q: Question) => void; daily?: boolean }) {
  const set = (patch: Partial<Question>) => onChange({ ...q, ...patch });
  return (
    <div className="cs-qe">
      <label className="cs-field wide"><span>Question</span><input autoFocus value={q.label} placeholder="What do you want to ask?" onChange={(e) => set({ label: e.target.value })} /></label>
      <div className="cs-field"><span>Answer type</span>
        <div className="seg" role="radiogroup" aria-label="Answer type">
          {KINDS.map((k) => <button key={k} role="radio" aria-checked={q.kind === k} onClick={() => q.kind !== k && onChange(changeKind(q, k))}>{KIND_LABEL[k]}</button>)}
        </div>
      </div>
      {!daily && <label className="cs-check"><input type="checkbox" checked={q.required} onChange={(e) => set({ required: e.target.checked })} /> They have to answer this</label>}

      {q.kind === "number" && (
        <div className="cs-row2">
          <div className="cs-field"><span>Unit</span><UnitPicker label="Unit" value={q.unit ?? ""} onChange={(v) => set({ unit: v })} /></div>
          {!daily && <label className="cs-field"><span>Fill it in for them from</span>
            <select value={q.prefillFrom ?? ""} onChange={(e) => set({ prefillFrom: (e.target.value || undefined) as Question["prefillFrom"] })}>
              <option value="">Nothing, they type it</option>
              <option value="weight_avg">Their weigh-ins (weekly average)</option>
              <option value="steps_avg">Their phone (average steps)</option>
            </select>
          </label>}
        </div>
      )}
      {q.kind === "scale" && (
        <div className="cs-row2">
          <label className="cs-field"><span>Word under 1</span><input value={q.low ?? ""} placeholder="e.g. Rubbish" onChange={(e) => set({ low: e.target.value })} /></label>
          <label className="cs-field"><span>Word under 10</span><input value={q.high ?? ""} placeholder="e.g. Great" onChange={(e) => set({ high: e.target.value })} /></label>
        </div>
      )}
      {q.kind === "choice" && (
        <div className="cs-field wide"><span>Answers they pick from</span>
          <div className="cs-opts">
            {(q.options ?? []).map((o, i) => (
              <div key={i} className="cs-opt">
                <input value={o} placeholder={`Answer ${i + 1}`} aria-label={`Answer ${i + 1}`} onChange={(e) => set({ options: (q.options ?? []).map((x, j) => (j === i ? e.target.value : x)) })} />
                <button onClick={() => set({ options: (q.options ?? []).filter((_, j) => j !== i) })} aria-label={`Remove answer ${i + 1}`} disabled={(q.options ?? []).length <= 2}>✕</button>
              </div>
            ))}
            <button className="cs-link" onClick={() => set({ options: [...(q.options ?? []), ""] })} disabled={(q.options ?? []).length >= 8}>+ Add an answer</button>
          </div>
        </div>
      )}
      {q.kind === "text" && (
        <label className="cs-field wide"><span>Greyed-out example in the box</span><input value={q.placeholder ?? ""} placeholder="e.g. Work, sleep, the kids" onChange={(e) => set({ placeholder: e.target.value })} /></label>
      )}
      <label className="cs-field wide"><span>Small print under it (optional)</span><input value={q.help ?? ""} placeholder="e.g. Same spot, same time of day" onChange={(e) => set({ help: e.target.value })} /></label>
    </div>
  );
}

/* ------------------------------ daily questions ------------------------------ */

/** The tier's daily questions: one flat list, everything optional, at most MAX_DAILY. */
function DailyEditor({ d, edit, openQ, setOpenQ, emit }: {
  d: DailyQuestions; edit: (fn: (d: DailyQuestions) => DailyQuestions) => void; openQ: string | null; setOpenQ: (id: string | null) => void; emit: (k: "selection" | "confirm") => void;
}) {
  const sections: CheckinSection[] = [{ id: "daily", title: "", questions: d.questions }];
  return (
    <div className="cs-editor">
      <p className="t-s muted" style={{ margin: "0 0 14px" }}>
        These sit on their Today screen under the habits, every day. Short is better: up to {MAX_DAILY}. Every one is optional, there are no points for them, and they never count towards anything. Answers show on each client&apos;s page.
      </p>
      <QuestionSections sections={sections} flat maxQuestions={MAX_DAILY} openQ={openQ} setOpenQ={setOpenQ} emit={emit}
        edit={(fn) => edit((x) => ({ ...x, questions: fn([{ id: "daily", title: "", questions: x.questions }])[0]?.questions ?? [] }))} />
    </div>
  );
}

function DailyPreview({ d }: { d: DailyQuestions }) {
  const [answers, setAnswers] = useState<Record<string, CheckinAnswer>>({});
  return (
    <div className="ci cs-ci">
      <div className="cs-ci-top"><div className="d-s">Rhys&apos;s daily questions</div><div className="t-xs muted">On Today, every day. All optional.</div></div>
      <section className="ci-sec dq">
        {d.questions.length === 0 && <p className="t-s muted" style={{ margin: 0 }}>No daily questions. Nothing shows on Today.</p>}
        {d.questions.map((q) => (
          <QuestionField key={q.id} idPrefix="pvd-" q={{ ...q, required: false }} value={answers[q.id]} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />
        ))}
      </section>
    </div>
  );
}

/* ------------------------------ units ------------------------------ */

/** The units Rhys uses most. Anything else goes in through "Other…", typed. */
export const UNITS = ["kg", "cm", "steps", "hours", "litres", "mins", "g", "kcal"] as const;
const OTHER = "__other";

/**
 * A unit picked from a short list, or typed after "Other…". A unit that isn't on the list (one
 * typed before, or "L") shows as Other with what was typed.
 */
export function UnitPicker({ value, onChange, label, placeholder = "Type it", className }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; className?: string }) {
  const known = (UNITS as readonly string[]).includes(value);
  const [other, setOther] = useState(!known && value !== "");
  const typing = other || (!known && value !== "");
  return (
    <span className={`cs-unit${className ? ` ${className}` : ""}`}>
      <select aria-label={label} value={typing ? OTHER : value} onChange={(e) => {
        if (e.target.value === OTHER) { setOther(true); if (known) onChange(""); return; }
        setOther(false);
        onChange(e.target.value);
      }}>
        <option value="">Pick a unit</option>
        {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        <option value={OTHER}>Other…</option>
      </select>
      {typing && <input value={value} maxLength={20} autoFocus={other && value === ""} placeholder={placeholder} aria-label={`Other ${label.charAt(0).toLowerCase()}${label.slice(1)}`} onChange={(e) => onChange(e.target.value)} />}
    </span>
  );
}

/* ------------------------------ habits editor ------------------------------ */

export function HabitsEditor({ hs, edit, emit, max = MAX_HABITS, start = 0, intro }: {
  hs: HabitDef[]; edit: (fn: (h: HabitDef[]) => HabitDef[]) => void; emit: (k: "selection" | "confirm") => void;
  /** how many this list can hold (fewer when it sits under someone's tier habits) */
  max?: number;
  /** numbering starts after this many */
  start?: number;
  intro?: ReactNode;
}) {
  const set = (i: number, patch: Partial<HabitDef>) => edit((x) => x.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <div className="cs-editor">
      {intro ?? <p className="t-s muted" style={{ margin: "0 0 14px" }}>These show on their Today screen. Pick the days each one counts. On days it doesn&apos;t, it isn&apos;t shown and can&apos;t be missed.</p>}
      <ol className="cs-habits">
        {hs.map((h, i) => (
          <li key={h.id} className="cs-habit">
            <div className="cs-habit-main">
              <input className="cs-habit-label" value={h.label} placeholder="What should they do?" aria-label={`Habit ${start + i + 1}`} onChange={(e) => set(i, { label: e.target.value })} />
              <input className="cs-habit-detail" value={h.detail ?? ""} placeholder="Detail (optional), e.g. 5g, any time" aria-label={`Detail for habit ${start + i + 1}`} onChange={(e) => set(i, { detail: e.target.value })} />
            </div>
            <div className="cs-acts">
              <button onClick={() => edit((x) => moveItem(x, i, i - 1))} disabled={i === 0} aria-label={`Move "${h.label}" up`}>↑</button>
              <button onClick={() => edit((x) => moveItem(x, i, i + 1))} disabled={i === hs.length - 1} aria-label={`Move "${h.label}" down`}>↓</button>
              <button onClick={() => edit((x) => x.filter((_, j) => j !== i))} aria-label={`Delete "${h.label}"`}>✕</button>
            </div>
            <div className="cs-habit-opts">
            <div className="cs-habit-kind">
              <div className="seg" role="radiogroup" aria-label={`How "${h.label}" is tracked`}>
                <button role="radio" aria-checked={h.kind === "tick"} onClick={() => set(i, { kind: "tick", target: undefined, unit: undefined })}>Tick</button>
                <button role="radio" aria-checked={h.kind === "target"} onClick={() => set(i, { kind: "target", target: h.target ?? 0, unit: h.unit ?? "" })}>Number to hit</button>
                <button role="radio" aria-checked={h.kind === "log"} onClick={() => set(i, { kind: "log", target: undefined, unit: h.unit ?? "" })}>Write a number</button>
              </div>
              {h.kind === "log" && (
                <span className="cs-target">
                  <UnitPicker label={`Unit for ${h.label}`} value={h.unit ?? ""} onChange={(v) => set(i, { unit: v })} />
                </span>
              )}
              {h.kind === "target" && (
                <span className="cs-target">
                  <input type="number" min={0} step="any" value={h.target ?? 0} aria-label={`Target for ${h.label}`} onChange={(e) => set(i, { target: Number(e.target.value) })} />
                  <UnitPicker label={`Unit for ${h.label}`} value={h.unit ?? ""} onChange={(v) => set(i, { unit: v })} />
                </span>
              )}
            </div>
            <div className="cs-days" role="group" aria-label={`Days for ${h.label}`}>
              {DAY_SHORT.map((d, di) => {
                const day = di + 1;
                const on = h.days.length === 0 || h.days.includes(day);
                return (
                  <button key={di} aria-pressed={on} aria-label={DAY_LONG[di]} onClick={() => {
                    const cur = h.days.length === 0 ? [1, 2, 3, 4, 5, 6, 7] : h.days;
                    const next = on ? cur.filter((x) => x !== day) : [...cur, day];
                    set(i, { days: next.length === 7 ? [] : next.sort() });
                  }}>{d}</button>
                );
              })}
              <span className="t-xs dim">{h.days.length === 0 ? "Every day" : daysLabel(h.days)}</span>
            </div>
            </div>
          </li>
        ))}
      </ol>
      <button className="cs-addsec" disabled={hs.length >= max} onClick={() => { edit((x) => [...x, blankHabit()]); emit("confirm"); }}>+ Add a habit</button>
    </div>
  );
}

/* ------------------------------ previews + diff ------------------------------ */

/** The questions as the client sees them, to tap around in. Nothing is saved from here. */
export function SectionsPreview({ sections, idPrefix = "pv-" }: { sections: CheckinSection[]; idPrefix?: string }) {
  const [answers, setAnswers] = useState<Record<string, CheckinAnswer>>(() => {
    const a: Record<string, CheckinAnswer> = {};
    for (const q of sections.flatMap((s) => s.questions)) if (q.kind === "number" && q.prefillFrom) a[q.id] = PREVIEW_WEEK[q.prefillFrom];
    return a;
  });
  return (
    <>
      {sections.length === 0 && <p className="t-s muted" style={{ padding: 20 }}>No questions yet.</p>}
      {sections.map((s) => (
        <section key={s.id} className="ci-sec">
          <h2 className="ci-h">{s.title || "Untitled section"}</h2>
          {s.intro && <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>{s.intro}</p>}
          {s.questions.map((q) => (
            <QuestionField key={q.id} idPrefix={idPrefix} q={q} value={answers[q.id]} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />
          ))}
        </section>
      ))}
    </>
  );
}

function CheckinPreview({ t }: { t: CheckinTemplate }) {
  return (
    <div className="ci cs-ci">
      <div className="cs-ci-top"><div className="d-s">{t.title || "Check-in"}</div><div className="t-xs muted">Due {DAY_LONG[t.dueDay - 1]}</div></div>
      <SectionsPreview sections={t.sections} />
      {(t.photos.slots.length > 0 || t.photos.extras > 0) && (
        <section className="ci-sec">
          <h2 className="ci-h">Photos</h2>
          <p className="t-xs muted" style={{ margin: "-6px 0 0" }}>
            {[t.photos.slots.map((s) => s.label.toLowerCase()).join(", "), t.photos.extras ? `up to ${t.photos.extras} other images` : ""].filter(Boolean).join(" and ")}. Optional.
          </p>
        </section>
      )}
    </div>
  );
}

/** Today's weekday in London, 1 = Monday. */
const londonWeekday = () => weekdayOf(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }));

export function HabitsPreview({ hs, weekday }: { hs: HabitDef[]; weekday?: number }) {
  // the real day in London, so the preview matches what the client sees on Today
  const today = weekday ?? londonWeekday();
  const shown = hs.filter((h) => h.days.length === 0 || h.days.includes(today));
  const hidden = hs.length - shown.length;
  return (
    <div className="cs-hp">
      <div className="label" style={{ padding: "16px 16px 10px" }} suppressHydrationWarning>Daily habits · {DAY_LONG[today - 1]}</div>
      {shown.length === 0 && <p className="t-s muted" style={{ padding: "0 16px" }}>Nothing on today.</p>}
      {shown.map((h) => (
        <div key={h.id} className="cs-hp-row">
          <span className="box" />
          <span>
            <span className="ht">{h.label || <span className="dim">Untitled habit</span>}</span>
            {h.detail && <span className="hd">{h.detail}</span>}
          </span>
          {h.kind === "target" && <span className="hv num">0 / {h.target?.toLocaleString("en-GB")} {h.unit}</span>}
          {h.kind === "log" && <span className="hv num">– {h.unit}</span>}
        </div>
      ))}
      {hidden > 0 && <p className="t-xs dim" style={{ padding: "10px 16px 0" }}>{hidden} more on other days</p>}
    </div>
  );
}

export function DiffList({ d }: { d: Diff }) {
  if (diffIsEmpty(d)) return <p className="t-s muted" style={{ margin: 0 }}>Only the wording around the questions changed (titles, order or photos).</p>;
  const rows: [string, string[], string][] = [["Added", d.added, "add"], ["Changed", d.changed, "chg"], ["Removed", d.removed, "rem"]];
  return (
    <dl className="cs-diff">
      {rows.filter(([, xs]) => xs.length).map(([k, xs, cls]) => (
        <div key={k} className={cls}><dt>{k}</dt><dd>{xs.map((x) => <span key={x}>{x}</span>)}</dd></div>
      ))}
    </dl>
  );
}

