"use client";

import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { BadgeCard, LevelBar, useSeenBadges } from "@/components/client/game/Game";
import { POINT_RULES, type Badge, type BadgeGroup, type Level } from "@/domain/engagement/game";
import "@/components/client/game/game.css";

const GROUPS: BadgeGroup[] = ["Training", "Records", "Check-ins", "Habits", "Time"];

/**
 * The badge cabinet: the whole list, known in advance. Earned ones show when; new ones sit face
 * down until tapped; locked ones are greyed with how to get them. Seen state stays on this phone.
 */
export function LiveBadges({ level, badges, owner }: { level: Level; badges: Badge[]; owner: string }) {
  const { seen, mark } = useSeenBadges(owner);
  const earned = badges.filter((b) => b.earnedOn).length;
  return (
    <ClientShell active="progress" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Level and badges</h1></header>
      <section className="section" aria-label="Your level">
        <LevelBar points={level.points} />
        <p className="t-xs dim" style={{ margin: "8px 0 0" }}><span className="num">{(level.to - level.points).toLocaleString("en-GB")}</span> points to level {level.level + 1}. Levels never go down.</p>
        <ul className="gm-rules" aria-label="How points work">
          {POINT_RULES.map((r) => <li key={r.what}><span>{r.what}</span><b className="num">+{r.points}</b>{r.note && <small>{r.note}</small>}</li>)}
        </ul>
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Badges">
        <div className="sec-head"><span className="label">Badges</span><span className="t-xs dim num">{earned} of {badges.length}</span></div>
        <p className="t-xs dim" style={{ marginTop: 0 }}>The full list, from your logs. Nothing here is for doing extra, and nothing gets taken away.</p>
        {GROUPS.map((g) => {
          const list = badges.filter((b) => b.group === g);
          return (
            <div key={g}>
              <div className="label gm-group">{g}</div>
              <ul className="gm-badges">
                {list.map((b) => <BadgeCard key={b.id} b={b} isNew={Boolean(b.earnedOn && seen && !seen.has(b.id))} onSeen={mark} />)}
              </ul>
            </div>
          );
        })}
      </section>
      <div className="sec-gap" />
      <section className="section">
        <Link href="/app/progress" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to progress</Link>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
