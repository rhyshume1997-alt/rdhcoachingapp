"use client";

import { WrappedLink } from "@/components/client/hooks/Hooks";
import Link from "next/link";
import { useCallback, useOptimistic, useRef, useState, useTransition } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { DrawnCheck, Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { I } from "@/components/client/icons";
import type { Today } from "@/server/live/client";
import type { Motivation } from "@/server/live/motivation";
import type { MyGame } from "@/server/live/game";
import { HabitRing, LevelBar, PointsFlights, useSeenBadges, type Flight } from "@/components/client/game/Game";
import { habitTick, levelName, POINTS } from "@/domain/engagement/game";
import { setHabitAction } from "@/server/actions/client";

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const kcal = (d: { proteinG: number; carbsG: number; fatG: number }) => d.proteinG * 4 + d.carbsG * 4 + d.fatG * 9;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

export function LiveToday({ t, news, booking, unread = 0, m, g, owner, wrapped }: { t: Today; news?: { id: string; title: string; pinned: boolean } | null; booking?: { bookable: boolean; next: { date: string; start: string; name: string } | null }; unread?: number; m?: Motivation; g?: MyGame; owner?: string; wrapped?: string | null }) {
  const { emit, celebrate } = useFeedback();
  const [, start] = useTransition();
  const [habits, setOptimistic] = useOptimistic(t.habits, (cur, upd: { id: string; done: boolean }) => cur.map((h) => (h.def.id === upd.id ? { ...h, done: upd.done } : h)));
  // points shown on the bar, and points including any still flying towards it
  const [points, setPoints] = useState(g?.level.points ?? 0);
  const pending = useRef(g?.level.points ?? 0);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [closedKey, setClosedKey] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const { seen } = useSeenBadges(owner ?? "");
  const fresh = seen && g ? g.badges.filter((b) => b.earnedOn && !seen.has(b.id)).length : 0;

  const toggle = (id: string, was: boolean, el: HTMLElement) => {
    const on = !was;
    const doneAfter = habits.filter((h) => h.done).length + (on ? 1 : -1);
    const closes = on && habits.length > 0 && doneAfter === habits.length;
    const tick = habitTick(pending.current, on);
    pending.current = tick.points;
    // one sound and buzz, synchronously in the tap: the biggest thing this tap did
    emit(!on ? "confirm" : tick.levelUp ? "levelUp" : closes ? "ringClosed" : "habitComplete");
    if (closes) setClosedKey((k) => k + 1);
    if (g && on && bar.current) {
      const a = el.getBoundingClientRect(), b = bar.current.getBoundingClientRect();
      const lv = tick.after;
      setFlights((f) => [...f, { id: Date.now() + Math.random(), text: `+${tick.points - tick.before.points}`, from: { x: a.right - 48, y: a.top + a.height / 2 }, to: { x: b.left + b.width * (lv.level > tick.before.level ? 1 : lv.progress), y: b.bottom - 4 } }]);
    } else {
      setPoints(tick.points);
    }
    start(async () => {
      setOptimistic({ id, done: on });
      await setHabitAction(id, on, null);
    });
  };
  const land = useCallback((fid: number) => {
    setFlights((f) => f.filter((x) => x.id !== fid));
    setPoints(pending.current);
  }, []);
  const levelUp = useCallback((n: number) => celebrate({ level: 4, eyebrow: "Level up", title: `Level ${n}`, detail: levelName(n), haptic: false }), [celebrate]);
  const done = habits.filter((h) => h.done).length;
  const w = t.active ?? t.next;
  return (
    <ClientShell active="today" live>
      <header className="app-top">
        <Wordmark height={22} />
        <div className="right" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <ThemeToggle compact />
          <Link href="/app/reminders" className="icon-btn" aria-label={unread ? `Reminders, ${unread} new` : "Reminders"}>
            <I.bell />
            {unread > 0 && <span className="dot" />}
          </Link>
          <Link href="/app/account" className="avatar" aria-label="Your account" style={{ textDecoration: "none" }}>{t.name.slice(0, 1).toUpperCase()}</Link>
        </div>
      </header>

      {t.status === "paused" && <div className="section"><p className="lv-empty">Your coaching&apos;s paused. Everything you&apos;ve logged is still here.</p></div>}

      <section className="hero" aria-label="Today's session">
        <div className="label accent">{longDate(t.today)}</div>
        {t.doneToday && !t.active ? (
          <>
            <h1 className="d-xxl hero-title">Done today</h1>
            <div className="hero-sub">{t.doneToday.title} is logged. Rhys can see it.</div>
          </>
        ) : w ? (
          <>
            <h1 className="d-xxl hero-title">{w.title}</h1>
            {"subtitle" in w && w.subtitle && <div className="hero-sub">{w.subtitle}</div>}
            <div className="hero-foot" style={{ marginTop: 16 }}>
              <Link className="btn btn-accent btn-lg btn-block" href={`/app/workout/${t.active?.templateId ?? t.next!.id}`} style={{ textDecoration: "none" }}>
                {t.active ? "Carry on" : "Start workout"} <I.arrow />
              </Link>
            </div>
          </>
        ) : (
          <>
            <h1 className="d-xxl hero-title">No programme yet</h1>
            <div className="hero-sub">Rhys is putting it together. It&apos;ll show up here when it&apos;s ready.</div>
          </>
        )}
      </section>

      {news && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="New from Rhys">
            <Link href={`/app/from-rhys?open=${news.id}`} className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
              <span>
                <span className="label accent" style={{ display: "block" }}>{news.pinned ? "From Rhys · pinned" : "New from Rhys"}</span>
                <span className="rt" style={{ display: "block", marginTop: 4 }}>{news.title}</span>
              </span>
              <I.chevron />
            </Link>
          </section>
        </>
      )}

      <div className="sec-gap" />
      <section className="section" aria-label="This week">
        {m && m.planned > 0 ? (
          <div className="lv-week">
            <div className="sec-head">
              <span className="label">{m.week.complete ? "Week done" : "This week"}</span>
              <span className={`t-xs num ${m.week.complete ? "accent" : "dim"}`}>{m.week.done} of {m.week.planned} planned {m.week.planned === 1 ? "session" : "sessions"}</span>
            </div>
            <ProgressBar value={m.week.done} max={m.week.planned} label={`${m.week.done} of ${m.week.planned} planned sessions this week`} />
          </div>
        ) : (
          <div className="sec-head"><span className="label">This week</span><span className="t-xs dim num">{t.sessionsThisWeek} {t.sessionsThisWeek === 1 ? "session" : "sessions"}</span></div>
        )}
        <div className="week">
          {t.week.map((d, i) => (
            <div key={d.date} className={`day ${d.trained ? "done" : ""}`}>
              <span className="dl">{DAYS[i]}</span>
              <span className="mk num" aria-label={`${d.date}${d.trained ? ", trained" : ""}`}>{d.trained ? <DrawnCheck done size={16} stroke={3} /> : Number(d.date.slice(8))}</span>
            </div>
          ))}
        </div>
        {m && m.weeksOnPlan > 0 && (
          <p className="t-xs muted lv-onplan"><b className="num">{m.weeksOnPlan}</b> {m.weeksOnPlan === 1 ? "week" : "weeks"} on plan since you started. A quiet week never takes one away.</p>
        )}
      </section>

      {m?.recap && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Last week">
            <div className="paper-note lv-recap">
              <div className="pr" />
              <div>
                <div className="pl">{m.recap.title} · {shortDate(m.recap.from)} to {shortDate(m.recap.to)}</div>
                <dl>
                  {m.recap.lines.map((l) => <div key={l.k}><dt>{l.k}</dt><dd className="num">{l.v}</dd></div>)}
                </dl>
              </div>
            </div>
          </section>
        </>
      )}

      {g && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Your level">
            <LevelBar ref={bar} points={points} href="/app/badges" onLevelUp={levelUp}
              extra={fresh > 0 ? <span className="gm-chip">{fresh} new {fresh === 1 ? "badge" : "badges"}</span> : null} />
            <p className="t-xs dim" style={{ margin: "8px 0 0" }}>{g.today > 0 ? <><b className="num">{g.today}</b> points today. </> : null}Points for planned sessions, check-ins and habits. Never for doing extra.</p>
            {wrapped && <WrappedLink name={wrapped} />}
          </section>
        </>
      )}

      {habits.length > 0 && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Daily habits">
            <div className="gm-ring-head">
              <HabitRing done={done} total={habits.length} closedKey={closedKey} />
              <div>
                <span className="label">Daily habits</span>
                <span className={`gm-ring-say${done === habits.length ? " done" : ""}`} style={{ display: "block" }}>{done === habits.length ? "All done today. Ring closed." : `${habits.length - done} to tick · ${POINTS.habit} points each`}</span>
              </div>
            </div>
            <div className="habits">
              {habits.map(({ def, done: on }) => (
                <Pressable key={def.id} className={`habit ${on ? "on" : ""}`} onClick={(e) => toggle(def.id, on, e.currentTarget)} aria-pressed={on} feedback={null} size="large">
                  <span className="box"><DrawnCheck done={on} size={18} stroke={3} /></span>
                  <span>
                    <span className="ht" style={{ display: "block" }}>{def.label}</span>
                    {(def.detail || def.target) && <span className="hd" style={{ display: "block" }}>{def.detail ?? `Target ${def.target!.toLocaleString("en-GB")}${def.unit ? ` ${def.unit}` : ""}`}</span>}
                  </span>
                  <span className="t-xs dim">{on ? "Tap to undo" : ""}</span>
                </Pressable>
              ))}
            </div>
          </section>
        </>
      )}
      <PointsFlights flights={flights} onLand={land} />

      {t.checkin.state !== "none" && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Check-in">
            <Link href="/app/check-in" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
              <span>
                <span className="rt" style={{ display: "block" }}>Weekly check-in</span>
                <span className="rs" style={{ display: "block" }}>
                  {t.checkin.state === "sent" ? "Sent this week. Nice one." : t.checkin.state === "upcoming" ? `Due ${longDate(t.checkin.dueOn!)} · about ${t.checkin.minutes} min` : t.checkin.state === "due" ? `Due today · about ${t.checkin.minutes} min` : "Still to do. Send it when you can."}
                </span>
              </span>
              <I.chevron />
            </Link>
          </section>
        </>
      )}

      {booking && (booking.next || booking.bookable) && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Sessions with Rhys">
            <Link href="/app/book" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
              <span>
                <span className="rt" style={{ display: "block" }}>{booking.next ? `Next session: ${new Date(`${booking.next.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}, ${booking.next.start}` : "Book a session with Rhys"}</span>
                <span className="rs" style={{ display: "block" }}>{booking.next ? `${booking.next.name}. See your bookings or book another` : "Pick a day and a time that suits you"}</span>
              </span>
              <I.chevron />
            </Link>
          </section>
        </>
      )}

      <div className="sec-gap" />
      <section className="section" aria-label="From Rhys">
        <Link href="/app/from-rhys" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <span>
            <span className="rt" style={{ display: "block" }}>From Rhys</span>
            <span className="rs" style={{ display: "block" }}>Announcements, files and anything Rhys has noticed</span>
          </span>
          <I.chevron />
        </Link>
        <Link href="/app/library" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <span>
            <span className="rt" style={{ display: "block" }}>Library</span>
            <span className="rs" style={{ display: "block" }}>Rhys&apos;s guides and videos</span>
          </span>
          <I.chevron />
        </Link>
      </section>

      {t.reply && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Rhys's reply">
            <div className="paper-note">
              <div className="pr" />
              <div>
                <div className="pl">Rhys · your check-in</div>
                <p style={{ whiteSpace: "pre-wrap" }}>{t.reply.text}</p>
              </div>
            </div>
          </section>
        </>
      )}

      {t.targets && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Food targets">
            <div className="sec-head"><span className="label">Food targets</span><Link href="/app/food">Log today</Link></div>
            {(["training", "rest"] as const).map((k) => {
              const d = t.targets![k];
              if (!d.daysPerWeek) return null;
              return (
                <div key={k} style={{ marginBottom: 10 }}>
                  <div className="t-xs dim" style={{ marginBottom: 6 }}>{k === "training" ? "Training days" : "Rest days"}</div>
                  <div className="facts">
                    <div><div className="v num">{kcal(d).toLocaleString("en-GB")}</div><div className="k">kcal</div></div>
                    <div><div className="v num">{d.proteinG}<small>g</small></div><div className="k">Protein</div></div>
                    <div><div className="v num">{d.carbsG}<small>g</small></div><div className="k">Carbs</div></div>
                    <div><div className="v num">{d.fatG}<small>g</small></div><div className="k">Fat</div></div>
                  </div>
                </div>
              );
            })}
          </section>
        </>
      )}
      <div className="sec-gap" />
    </ClientShell>
  );
}
