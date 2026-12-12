"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { BackLink } from "@/components/ui/BackLink";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ComponentProps } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { I } from "@/components/client/icons";
import { Wordmark } from "@/components/brand/Wordmark";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast, type ToastMsg } from "@/components/feedback/Toast";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { duration, ease } from "@/lib/motion/tokens";
import { addTeamWinAction, changeTeamWinAction } from "@/server/actions/team";
import type { MyWin, TeamItem } from "@/server/live/team";
import { renderProofStory } from "./proof-story";
import { ShareToLiftingLab } from "./ShareToLiftingLab";
import "./proof.css";

/**
 * Team wins, in the client app: what other people Rhys coaches have hit lately, with no names, and
 * only because they chose to put it here. No reactions, no counts, no "most". Below it, their own
 * wins: add one to Team wins (numbers off unless they say), take it off, or share it to Lifting Lab.
 */

function Btn(p: ComponentProps<typeof motion.button>) {
  const reduce = useReducedMotion();
  const { emit } = useFeedback();
  return <motion.button {...p} data-press="motion" whileTap={reduce || p.disabled ? undefined : { scale: 0.97 }} transition={{ duration: duration.fast, ease: ease.out }} onPointerDown={(e) => { emit("selection"); p.onPointerDown?.(e); }} />;
}

/** On Today: a quiet link in. */
export function TeamWinsLink() {
  return (
    <>
      <div className="sec-gap" />
      <section className="section" aria-label="Team wins">
        <Link href="/app/team" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <span>
            <span className="rt" style={{ display: "block" }}>Team wins</span>
            <span className="rs" style={{ display: "block" }}>What other people Rhys coaches have hit lately. No names.</span>
          </span>
          <I.chevron />
        </Link>
      </section>
    </>
  );
}

const KIND: Record<string, string> = { pr: "PB", lift: "Since you started", goal: "Goal hit", weeks: "On plan" };

function OwnWin({ w }: { w: MyWin }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [numbers, setNumbers] = useState(w.team?.numbers ?? false);
  const [sharing, setSharing] = useState(false);
  const [img, setImg] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!sharing) return;
    let gone = false, url = "";
    renderProofStory(w.story, document.documentElement.dataset.theme === "dark" ? "dark" : "light").then((b) => {
      if (gone) return;
      url = URL.createObjectURL(b);
      setImg({ blob: b, url });
    }).catch(() => {});
    return () => { gone = true; if (url) URL.revokeObjectURL(url); setImg(null); };
  }, [sharing, w.story]);
  // the buzz happens in the tap (Btn); this only reports back
  const act = (job: () => Promise<{ ok: boolean; error?: string }>, done: ToastMsg) => start(async () => {
    const r = await job().catch(() => ({ ok: false as const, error: "Check your signal and try again." }));
    if (!r.ok) { toast({ title: "That didn't go", body: "error" in r ? r.error : undefined, tone: "problem" }); return; }
    toast(done);
    router.refresh();
  });
  const teamId = w.team?.id;
  // taking it off can be undone: it goes back on through the same action and checks
  const takeOff = () => teamId && act(() => changeTeamWinAction(teamId, { on: false }), {
    title: "Taken off", body: "It's gone from Team wins.",
    action: { label: "Undo", onClick: () => act(() => changeTeamWinAction(teamId, { on: true }), { title: "Back in Team wins" }) },
  });
  const on = Boolean(w.team?.on);
  return (
    <article className="pfc-done" aria-label={`Your win: ${w.win.title}`}>
      <div className="label">{KIND[w.win.kind]}</div>
      <div className="t" style={{ marginTop: 2 }}>{w.win.title}: {w.win.from ? `${w.win.from} → ` : ""}{w.win.big}</div>
      <div className="s">{w.win.detail}</div>
      {w.team?.hidden && on ? <p className="pf-hint">Rhys has kept this one off Team wins.</p> : null}
      <div className="pft-acts">
        {on ? (
          <>
            <span className="pf-chip yes">In Team wins</span>
            <Btn type="button" className="btn btn-ghost pf-btn" disabled={pending} onClick={takeOff}>Take it off</Btn>
          </>
        ) : w.canAdd ? (
          <Btn type="button" className="btn btn-line pf-btn" disabled={pending} onClick={() => act(() => addTeamWinAction(w.key, numbers), { title: "Added to Team wins", body: numbers ? "With the numbers. No name." : "No name, no numbers." })}>Add to Team wins</Btn>
        ) : null}
        <Btn type="button" className="btn btn-line pf-btn" aria-expanded={sharing} onClick={() => setSharing(!sharing)}>{sharing ? "Close" : "Share…"}</Btn>
      </div>
      {(on || w.canAdd) && (
        <label className="pft-check">
          <input type="checkbox" checked={numbers} disabled={pending} onChange={(e) => {
            const next = e.target.checked;
            setNumbers(next);
            emit("selection");
            if (on) act(() => changeTeamWinAction(w.team!.id, { numbers: next }), { title: next ? "Numbers showing" : "Numbers hidden" });
          }} />
          Show the numbers in Team wins
        </label>
      )}
      {sharing && (
        <motion.div className="pft-share" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: duration.base, ease: ease.out }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="pf-prev">{img ? <img src={img.url} alt={`Story: ${w.story.eyebrow}, ${w.story.big}`} /> : "Drawing…"}</div>
          <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
            <p className="t-s" style={{ margin: 0 }}>{w.caption}</p>
            <ShareToLiftingLab blob={img?.blob ?? null} caption={w.caption} fileName={`my-${w.win.kind}.png`} className="btn btn-accent" />
            <span className="pf-hint" style={{ margin: 0 }}>Just the lift and the set. Your weight, photos, food and check-ins never go in.</span>
          </div>
        </motion.div>
      )}
    </article>
  );
}

export function TeamWins({ feed, wins, liftingLab }: { feed: TeamItem[]; wins: MyWin[]; liftingLab: string | null }) {
  return (
    <ClientShell active="more" live>
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 6 }}>
        <BackLink href="/app/more" label="More" />
        <div className="label accent">Team</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Team wins</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>What other people Rhys coaches have hit in the last two weeks. No names. Only what they chose to put here.</p>
      </section>

      <section className="section" aria-label="Recent team wins">
        {feed.length ? (
          <ul className="pft-feed">
            {feed.map((f) => (
              <li key={f.id} className={`pft-item ${f.kind}`}>
                <span className="pf-rule" aria-hidden />
                <span>
                  <span className="t">{f.line}</span>
                  {f.numbers && <span className="s">{f.numbers}</span>}
                </span>
                {f.mine && <span className="pf-chip">Yours</span>}
              </li>
            ))}
          </ul>
        ) : <p className="lv-empty">Nothing in the last two weeks yet.</p>}
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Your wins">
        <div className="sec-head"><span className="label">Your wins</span></div>
        <p className="pf-hint" style={{ marginTop: 0 }}>From what you&apos;ve logged. Add one to Team wins if you like: no name, and no numbers unless you tick the box. Take it off any time.</p>
        {wins.length ? wins.map((w) => <OwnWin key={w.key} w={w} />) : <p className="lv-empty">Nothing yet. PBs and goals show up here as you log sessions.</p>}
        {liftingLab && <a className="btn btn-line btn-block" style={{ textDecoration: "none", marginTop: 14 }} href={liftingLab} target="_blank" rel="noopener noreferrer">Open Lifting Lab</a>}
      </section>
      <div className="sec-gap" />
      <section className="section">
        <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to today</Link>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
