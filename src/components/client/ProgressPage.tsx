"use client";

import Link from "next/link";
import { ClientShell, ProtoBar } from "./ClientShell";
import { fmtDay } from "./FromRhysPage";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { ProgressBar } from "@/components/motion/primitives";
import { forClient } from "@/domain/coaching/broadcasts";
import { goalProgress, nextSessionMilestone, strengthSinceStart, weeksBetween } from "@/domain/engagement/progress";
import { liftAnalogy, mapLiftGoal } from "@/domain/engagement/goals";
import { GoalChart } from "./GoalChart";
import "./extras.css";
import { fmtKg } from "@/domain/training/records";
import * as F from "@/prototype/fixtures";
import { GOALS, LIFT_HISTORY, TIMELINE } from "@/prototype/from-rhys";
import { useFromRhys } from "@/prototype/from-rhys-store";
import { WEEKS } from "@/prototype/plans";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";

const fmtMonth = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const set = (p: { loadKg: number; reps: number }) => `${fmtKg(p.loadKg)} × ${p.reps}`;

/**
 * Since you started. Everything here is about turning up and getting stronger. No bodyweight,
 * no photos, nothing that rewards doing extra.
 */
export function ProgressPage() {
  const [data, , hydrated] = useFromRhys();
  const [setup] = useCoachSetup();
  const weeks = weeksBetween(F.client.joined, F.TODAY);
  const lifts = Object.values(LIFT_HISTORY).map((h) => strengthSinceStart(h, F.TODAY)).filter((x) => x != null);
  const upCount = lifts.filter((l) => l.changeKg > 0).length;
  const next = nextSessionMilestone(F.client.sessionsCompleted);
  const block = WEEKS[DEMO_CLIENT_ID] ?? [];
  // capped at planned, so extra sessions never count for more
  const blockDone = block.reduce((a, w) => a + Math.min(w.sessionsDone, w.sessionsPlanned), 0);
  const blockPlanned = block.reduce((a, w) => a + w.sessionsPlanned, 0);
  const biggest = [...lifts].sort((a, b) => b.changeKg - a.changeKg)[0];
  const analogy = biggest ? liftAnalogy(biggest.changeKg) : null;
  const lastWin = hydrated ? forClient(data, DEMO_CLIENT_ID, setup.clientTier[DEMO_CLIENT_ID]).wins[0] : undefined;

  return (
    <ClientShell active="progress">
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/coach", label: "From Rhys" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>

      <section className="section" style={{ paddingBottom: 20 }}>
        <div className="label accent">Progress</div>
        <h1 className="d-xl" style={{ margin: "8px 0 4px" }}>Since you started</h1>
        <div className="t-s muted">You started with Rhys on {new Date(F.client.joined).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.</div>
      </section>

      <section className="section" aria-label="So far">
        <div className="pg-facts">
          <div><div className="v num">{F.client.sessionsCompleted}</div><div className="k">sessions</div></div>
          <div><div className="v num">{weeks}</div><div className="k">weeks</div></div>
          <div><div className="v num accent">{upCount}/{lifts.length}</div><div className="k">main lifts up</div></div>
        </div>
      </section>

      {blockPlanned > 0 && (
        <section className="section" aria-label="This block" style={{ paddingTop: 0 }}>
          <div className="xx-week">
            <div className="top"><span className="label">This block so far</span><span className="t-xs muted num">{blockDone} of {blockPlanned} planned sessions</span></div>
            <ProgressBar value={blockDone} max={blockPlanned} label="Planned sessions done this block" />
            <div className="t-s">{blockDone / blockPlanned >= 0.9 ? "That's what turning up looks like. It's most of the work." : blockDone / blockPlanned >= 0.7 ? "Most weeks, every session. That's what moves the numbers." : "Every planned session you get in counts. Rest days never count against you."}</div>
          </div>
        </section>
      )}

      {lastWin && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Latest from Rhys">
            <div className="paper-note">
              <span className="pr" />
              <div>
                <div className="pl">Rhys · {fmtDay(lastWin.sentAt)}</div>
                <p>{lastWin.text}</p>
                <div className="act"><Link href="/client/coach" style={{ fontSize: 13.5, fontWeight: 700, color: "var(--paper-ink)", textUnderlineOffset: 3 }}>Everything from Rhys</Link></div>
              </div>
            </div>
          </section>
        </>
      )}

      <div className="sec-gap" />
      <section className="section" aria-label="Strength">
        <div className="sec-head"><span className="label">Then and now</span></div>
        <div className="pg-lifts">
          {lifts.map((l) => (
            <div key={l.exerciseId} className="pg-lift">
              <div>
                <div className="rt">{l.name}</div>
                <div className="rs num">{set(l.then)} in {fmtMonth(l.since)} · <b>{set(l.now)}</b> now</div>
              </div>
              {l.changePct > 0 ? <span className="pg-up num" aria-label={`${l.changePct} percent stronger`}>+{l.changePct}%</span> : <span className="pg-flat">Holding</span>}
            </div>
          ))}
        </div>
        {analogy && biggest && <p className="t-s" style={{ margin: "12px 0 0" }}><b>{biggest.name}:</b> {analogy}</p>}
        <p className="pg-how">Your best set from your first two weeks against your best from the last four. Reps count, so 8 reps at the same weight beats 6.</p>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Rhys's targets">
        <div className="sec-head"><span className="label">What Rhys is aiming you at</span></div>
        <div>
          {GOALS.map((g, i) => {
            const h = g.exerciseId ? LIFT_HISTORY[g.exerciseId] : undefined;
            const m = h && g.targetKg && g.reps ? mapLiftGoal(h.points, g.targetKg, g.reps, F.TODAY) : null;
            if (!m || !h) return null;
            const pct = Math.round(m.journey * 100);
            const p = goalProgress(g, h);
            return (
              <div key={g.id} className="pg-goal">
                <div className="top">
                  <span className="d-s">{g.label}</span>
                  <span className="t-xs muted num">{m.hit ? "Done" : `${pct}% there`}</span>
                </div>
                <ProgressBar value={m.journey} max={1} label={`${g.label}: ${pct}% of the way from where you started`} />
                {i === 0 && <GoalChart points={h.points} targetKg={g.targetKg!} reps={g.reps!} map={m} today={F.TODAY} label={g.label} />}
                <div className="gs num">
                  {m.hit ? "Done. Rhys will set the next one." : `${p.best ? `Best so far ${set(p.best)}${p.toGoKg ? ` · ${fmtKg(p.toGoKg)} to go` : " · reps to go"} · ` : ""}At your rate, about ${fmtMonth(m.realisticBy)}`}
                  {g.note && !m.hit ? ` · ${g.note.toLowerCase()}` : ""}
                </div>
              </div>
            );
          })}
          <Link href="/client/goals" className="btn btn-line" style={{ width: "100%", marginTop: 14, textDecoration: "none" }}>Your goals and the route to each</Link>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Next milestone">
        <div className="milestone">
          <div className="top">
            <span className="d-s">{next.label}</span>
            <span className="num t-s muted"><b style={{ color: "var(--ink)" }}>{next.current}</b>/{next.target}</span>
          </div>
          <ProgressBar value={next.current} max={next.target} label={`Sessions toward ${next.target}`} />
          <div className="t-xs dim" style={{ marginTop: 8 }}>{next.target - next.current} planned sessions to go. Rest days never count against you.</div>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Timeline">
        <div className="sec-head"><span className="label">How you got here</span></div>
        <ol className="pg-tl">
          {[...TIMELINE].reverse().map((t) => (
            <li key={t.date + t.title} data-kind={t.kind}>
              <div className="td">{fmtMonth(t.date)}</div>
              <div className="tt">{t.title}</div>
              {t.detail && <div className="tx">{t.detail}</div>}
            </li>
          ))}
        </ol>
      </section>
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}
