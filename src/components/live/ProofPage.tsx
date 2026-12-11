"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast, type ToastMsg } from "@/components/feedback/Toast";
import { duration, ease } from "@/lib/motion/tokens";
import { fmtDay, STATUS_LABEL, type ProofStatus } from "@/domain/engagement/proof";
import { BackLink } from "@/components/ui/BackLink";
import { SETUP } from "./PageHead";
import { BACK_TO_SETUP } from "./setup-pages";
import { askAction, dismissAction, undismissAction, reviewLinkAction } from "@/server/actions/proof";
import { hideTeamWinAction, liftingLabLinkAction, postTeamWinAction } from "@/server/actions/team";
import type { AskView, ProofBoard } from "@/server/live/proof";
import type { CoachTeamItem } from "@/server/live/team";
import { renderProofStory, type StoryTheme } from "./proof-story";
import { ShareToLiftingLab } from "./ShareToLiftingLab";
import "./proof.css";

/**
 * Rhys's Proof page: who's worth asking, what he can use (only with a yes), the wins in everyone's
 * logs, and his Google review link. Asking is always Rhys's tap. Review asks go the same way to
 * everyone: Google bans review gating, so nothing here filters by stars or answers.
 */

const PRESS = 0.97;
function Btn(p: ComponentProps<typeof motion.button>) {
  const reduce = useReducedMotion();
  const { emit } = useFeedback();
  return <motion.button {...p} data-press="motion" whileTap={reduce || p.disabled ? undefined : { scale: PRESS }} transition={{ duration: duration.fast, ease: ease.out }} onPointerDown={(e) => { emit("selection"); p.onPointerDown?.(e); }} />;
}

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;
const day = (iso: string) => fmtDay(iso.slice(0, 10));
const KIND: Record<string, string> = { pr: "PR", lift: "Since starting", goal: "Goal hit", weeks: "On plan" };
const ASKED: Record<AskView["kind"], string> = { testimonial: "A few words", win: "To use a win", review: "A Google review" };

function Chip({ s, kind }: { s: ProofStatus; kind?: AskView["kind"] }) {
  const label = s === "no" && kind === "testimonial" ? "Just for you" : STATUS_LABEL[s];
  return <span className={`pf-chip ${s}`}>{label}</span>;
}

function useAct() {
  const toast = useToast();
  const { emit } = useFeedback();
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const run = (job: () => Promise<{ ok: boolean; error?: string }>, done: ToastMsg) => start(async () => {
    const r = await job();
    if (!r.ok) { emit("warning"); toast({ title: "That didn't go", body: "error" in r ? r.error : undefined }); return; }
    emit("success");
    toast(done);
    router.refresh();
  });
  return { pending, run };
}

const fade = (reduce: boolean | null) => ({
  initial: reduce ? { opacity: 0 } : { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  exit: reduce ? { opacity: 0 } : { opacity: 0, y: -4 },
  transition: { duration: duration.base, ease: ease.out },
});

/* ------------------------------ asking ------------------------------ */

function Suggestions({ board }: { board: ProofBoard }) {
  const { pending, run } = useAct();
  const reduce = useReducedMotion();
  const joined = board.clients.filter((c) => c.joined);
  const [who, setWho] = useState(joined[0]?.id ?? "");
  return (
    <section className="pf-sec" aria-label="Worth asking">
      <h2 className="d-s">Worth asking</h2>
      <p className="pf-hint">At 12, 26 and 52 weeks with you, a goal hit or a real PR. Nothing goes to anyone until you tap Ask.</p>
      <AnimatePresence initial={false}>
        {board.suggestions.map((s) => (
          <motion.div key={s.key} className="pf-row" {...fade(reduce)}>
            <div><div className="t">{s.text}</div><div className="s">{s.why} · {day(s.milestone.date)}</div></div>
            <div className="pf-acts">
              <Btn type="button" className="btn btn-accent pf-btn" disabled={pending} onClick={() => run(() => askAction(s.clientId, s.ask, s.key), { title: "Asked", body: `${first(s.name)} will see it in the app.` })}>Ask</Btn>
              <Btn type="button" className="btn btn-ghost pf-btn" disabled={pending} onClick={() => run(() => dismissAction(s.key), { title: "Hidden", body: "It won't come back for this one.", action: { label: "Undo", onClick: () => run(() => undismissAction(s.key), { title: "Back in the list" }) } })}>Not now</Btn>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      {!board.suggestions.length && <p className="pf-empty">Nobody right now. People show up here as they reach a milestone.</p>}
      {!board.reviewUrl && <p className="pf-hint">Save your Google review link below to get review suggestions too.</p>}
      {joined.length > 0 && (
        <div className="pf-manual">
          <label className="label" htmlFor="pf-who">Or ask someone</label>
          <select id="pf-who" value={who} onChange={(e) => setWho(e.target.value)}>{joined.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <Btn type="button" className="btn btn-line pf-btn" disabled={pending || !who} onClick={() => run(() => askAction(who, "testimonial", "manual"), { title: "Asked", body: "They'll see it in the app." })}>Ask for a few words</Btn>
          {board.reviewUrl && <Btn type="button" className="btn btn-line pf-btn" disabled={pending || !who} onClick={() => run(() => askAction(who, "review", "manual"), { title: "Asked", body: "They'll see it in the app." })}>Ask for a Google review</Btn>}
        </div>
      )}
    </section>
  );
}

/* ------------------------------ ready to use ------------------------------ */

function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client"; }

type TeamBoard = { items: CoachTeamItem[]; byWin: Record<string, "on" | "off" | "hidden"> };
const TEAM_STATE: Record<"on" | "off" | "hidden", string> = { on: "In Team wins", off: "They took it off Team wins", hidden: "Hidden from Team wins" };

function Usable({ a, team, lab }: { a: AskView; team?: "on" | "off" | "hidden"; lab: string | null }) {
  const u = a.usable!;
  const { pending, run } = useAct();
  const toast = useToast();
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<StoryTheme>("light");
  const [caption, setCaption] = useState(u.caption);
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null);
  useEffect(() => {
    if (!open) return;
    let gone = false, url = "";
    renderProofStory(u.story, theme).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setImg({ url, blob });
    }).catch(() => toast({ title: "Couldn't draw it", body: "Try again in a moment." }));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [open, theme, u.story, toast]);
  const download = () => {
    if (!img) return;
    emit("confirm");
    const link = document.createElement("a");
    link.href = img.url;
    link.download = `rdh-${a.kind}-${slug(u.who ?? "a-client")}-${theme}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast({ title: "Downloaded", body: "1080 × 1920, ready for a story." });
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(caption); emit("confirm"); toast({ title: "Caption copied" }); }
    catch { emit("warning"); toast({ title: "Couldn't copy", body: "Select the text and copy it instead." }); }
  };
  const what = a.kind === "win" && a.win ? `${a.win.title}: ${a.win.from ? `${a.win.from} → ` : ""}${a.win.big}` : `"${a.quote}"`;
  return (
    <article className="pf-use" aria-label={`${a.name}: ${a.kind === "win" ? "win" : "their words"}`}>
      <div className="pf-use-h">
        <div className="t pf-quote">{what}</div>
        <Chip s={a.status} />
      </div>
      <p className="pf-hint" style={{ marginTop: 4 }}>
        {a.name} · {u.who ? "with their first name" : "without their name (“A client”)"}{a.stars ? ` · ${"★".repeat(a.stars)}${"☆".repeat(5 - a.stars)}` : ""} · said yes {day(a.answeredAt!)}
      </p>
      {!open ? (
        <div className="pf-acts" style={{ justifyContent: "flex-start", marginTop: 10 }}>
          <Btn type="button" className="btn btn-accent pf-btn" onClick={() => setOpen(true)}>Make story and caption</Btn>
        </div>
      ) : (
        <motion.div className="pf-make" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: duration.base, ease: ease.out }}>
          <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
            <label className="lv-f">Caption, yours to edit
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} />
            </label>
            <div className="pf-acts" style={{ justifyContent: "flex-start" }}>
              <Btn type="button" className="btn btn-line pf-btn" onClick={() => void copy()}>Copy caption</Btn>
              <Btn type="button" className="btn btn-accent pf-btn" disabled={!img} onClick={download}>Download story</Btn>
              <div className="seg" role="radiogroup" aria-label="Story colours">
                {(["light", "dark"] as const).map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => { setImg(null); setTheme(t); }}>{t === "light" ? "Light" : "Dark"}</button>
                ))}
              </div>
            </div>
            {a.kind === "win" && (
              <div className="pf-acts" style={{ justifyContent: "flex-start" }}>
                <ShareToLiftingLab blob={img?.blob ?? null} caption={caption} fileName={`rdh-win-${slug(u.who ?? "a-client")}.png`} className="btn btn-line" />
                {lab && <a className="btn btn-ghost pf-btn" href={lab} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open Lifting Lab</a>}
                {team ? <span className="pf-hint" style={{ margin: 0 }}>{TEAM_STATE[team]}</span>
                  : <Btn type="button" className="btn btn-line pf-btn" disabled={pending} onClick={() => run(() => postTeamWinAction(a.id), { title: "In Team wins", body: "No name and no numbers. They can add the numbers or take it off." })}>Add to Team wins</Btn>}
              </div>
            )}
            <p className="pf-hint">{a.kind === "win" ? "The numbers are their real logged sets." : "Their words, as they wrote them."} If they change their mind it drops off this list, so check here before you post.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="pf-prev">{img ? <img src={img.url} alt={`Story preview: ${u.story.eyebrow}, ${u.story.big}`} /> : "Drawing…"}</div>
        </motion.div>
      )}
    </article>
  );
}

/* ------------------------------ the bank ------------------------------ */

function Bank({ board }: { board: ProofBoard }) {
  const { pending, run } = useAct();
  const groups = useMemo(() => {
    const m = new Map<string, ProofBoard["wins"]>();
    for (const w of board.wins) (m.get(w.clientId) ?? m.set(w.clientId, []).get(w.clientId)!).push(w);
    return [...m.values()];
  }, [board.wins]);
  return (
    <section className="pf-sec" aria-label="Proof bank">
      <h2 className="d-s">Proof bank</h2>
      <p className="pf-hint">Wins from what they&apos;ve logged, newest first: PRs, lifts since they started, goals hit and weeks on plan. Never bodyweight, photos, food or volume.</p>
      {!groups.length && <p className="pf-empty">Nothing yet. Wins show up once people have a few weeks of sessions logged.</p>}
      {groups.map((g) => (
        <div key={g[0]!.clientId} className="pf-group" aria-label={`${g[0]!.name}'s wins`} role="group">
          <span className="label">{g[0]!.name}</span>
          {g.map((w) => (
            <div key={w.key} className={`pf-win ${w.kind}`}>
              <span className="pf-rule" aria-hidden />
              <div>
                <div className="k">{KIND[w.kind]} · {day(w.date)}</div>
                <div className="t">{w.title}: {w.from ? `${w.from} → ` : ""}{w.big}</div>
                <div className="s">{w.detail}</div>
              </div>
              <div className="pf-acts">
                {w.ask ? <Chip s={w.ask.status} kind="win" />
                  : w.joined ? <Btn type="button" className="btn btn-line pf-btn" disabled={pending} onClick={() => run(() => askAction(w.clientId, "win", w.key), { title: "Asked", body: `${first(w.name)} can say yes or no in the app.` })}>Ask to use this</Btn>
                  : <span className="pf-hint" style={{ margin: 0 }}>Not in the app yet</span>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function Asks({ asks }: { asks: AskView[] }) {
  return (
    <section className="pf-sec" aria-label="Your asks">
      <h2 className="d-s">Your asks</h2>
      <p className="pf-hint">Everything you&apos;ve asked, and where it stands. Their answers never go in a notification.</p>
      {!asks.length && <p className="pf-empty">You haven&apos;t asked anyone yet.</p>}
      {asks.map((a) => (
        <div key={a.id} className="pf-row">
          <div>
            <div className="t">{a.name} · {ASKED[a.kind]}</div>
            <div className="s">
              {a.kind === "win" && a.win ? `${a.win.title}: ${a.win.from ? `${a.win.from} → ` : ""}${a.win.big}. ` : ""}
              {a.kind === "testimonial" && a.quote ? `"${a.quote.length > 120 ? `${a.quote.slice(0, 119)}…` : a.quote}" ` : ""}
              Asked {day(a.askedAt)}{a.answeredAt ? `, answered ${day(a.answeredAt)}` : ""}
            </div>
          </div>
          <Chip s={a.status} kind={a.kind} />
        </div>
      ))}
    </section>
  );
}

/** What's in Team wins: Rhys sees names (they're his clients); clients never do. He can hide anything. */
function Team({ items }: { items: CoachTeamItem[] }) {
  const { pending, run } = useAct();
  return (
    <section className="pf-sec" aria-label="Team wins">
      <h2 className="d-s">Team wins</h2>
      <p className="pf-hint">What clients see in their app from the last two weeks, with no names and no numbers unless they chose to show them. They put it there or said yes to you using it. Hide anything you&apos;d rather wasn&apos;t there.</p>
      {!items.length && <p className="pf-empty">Nothing in Team wins right now.</p>}
      {items.map((t) => (
        <div key={t.id} className={`pf-team${t.hidden ? " hidden" : ""}`}>
          <div>
            <div className="t">{t.line}</div>
            <div className="s">{t.name} · {t.postedBy === "client" ? "they added it" : "you added it"}{t.numbers ? ` · ${t.numbers}` : ""}{t.hidden ? " · hidden" : ""}</div>
          </div>
          <Btn type="button" className="btn btn-ghost pf-btn" disabled={pending} onClick={() => run(() => hideTeamWinAction(t.id, !t.hidden), { title: t.hidden ? "Showing again" : "Hidden", body: t.hidden ? undefined : "Nobody sees it in Team wins now." })}>{t.hidden ? "Show" : "Hide"}</Btn>
        </div>
      ))}
    </section>
  );
}

function LiftingLabLink({ url }: { url: string | null }) {
  const { pending, run } = useAct();
  const [v, setV] = useState(url ?? "");
  return (
    <section className="pf-sec" aria-label="Lifting Lab link">
      <h2 className="d-s">Lifting Lab link</h2>
      <p className="pf-hint">Optional. The group&apos;s invite link from WhatsApp (Group info, Invite via link). Clients get an Open Lifting Lab button. Sharing always picks the group in WhatsApp: a link can&apos;t post straight into it.</p>
      <div className="pf-set">
        <label className="lv-f">Invite link<input type="url" inputMode="url" placeholder="https://chat.whatsapp.com/…" value={v} onChange={(e) => setV(e.target.value)} maxLength={120} /></label>
        <Btn type="button" className="btn btn-accent pf-btn" disabled={pending || v.trim() === (url ?? "")} onClick={() => run(() => liftingLabLinkAction(v), { title: v.trim() ? "Saved" : "Removed" })}>Save</Btn>
      </div>
      {url && <a className="btn btn-ghost pf-btn" href={url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none", marginTop: 8, display: "inline-flex" }}>Open Lifting Lab</a>}
    </section>
  );
}

function ReviewLink({ url }: { url: string | null }) {
  const { pending, run } = useAct();
  const [v, setV] = useState(url ?? "");
  return (
    <section className="pf-sec" aria-label="Google review link">
      <h2 className="d-s">Google review link</h2>
      <p className="pf-hint">From your Google Business Profile: Ask for reviews, then copy the link. It starts with https://g.page, google.com or goo.gl.</p>
      <div className="pf-set">
        <label className="lv-f">Link<input type="url" inputMode="url" placeholder="https://g.page/r/…/review" value={v} onChange={(e) => setV(e.target.value)} maxLength={300} /></label>
        <Btn type="button" className="btn btn-accent pf-btn" disabled={pending || v.trim() === (url ?? "")} onClick={() => run(() => reviewLinkAction(v), { title: v.trim() ? "Saved" : "Removed", body: v.trim() ? "Review suggestions will show up at milestones." : undefined })}>Save</Btn>
      </div>
      <p className="pf-hint">Everyone gets asked the same way, whatever they&apos;ve said before. Google doesn&apos;t allow only asking the happy ones.</p>
    </section>
  );
}

export function ProofPage({ board, team }: { board: ProofBoard; team: TeamBoard }) {
  const usable = board.asks.filter((a) => a.usable);
  return (
    <div className="pf">
      <div className="mh">
        <div>
          <BackLink {...BACK_TO_SETUP} className="mh-back" />
          <div className="label">{SETUP}</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Reviews &amp; wins</h1>
          <div className="sub">Wins from what your clients log, and their words when they say yes. Nothing&apos;s yours to use until they do, and they can change their mind.</div>
        </div>
      </div>
      <Suggestions board={board} />
      <section className="pf-sec" aria-label="Ready to use">
        <h2 className="d-s">Ready to use</h2>
        <p className="pf-hint">Only what they&apos;ve said yes to. If someone takes it back, it goes from here straight away.</p>
        {usable.length ? usable.map((a) => <Usable key={a.id} a={a} team={team.byWin[`${a.clientId}|${a.sourceKey}`]} lab={board.liftingLabUrl} />) : <p className="pf-empty">Nothing yet. Ask, and when someone says yes it shows up here.</p>}
      </section>
      <Bank board={board} />
      <Team items={team.items} />
      <Asks asks={board.asks} />
      <ReviewLink url={board.reviewUrl} />
      <LiftingLabLink url={board.liftingLabUrl} />
    </div>
  );
}
