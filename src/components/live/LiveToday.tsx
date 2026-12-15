"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { WrappedLink } from "@/components/client/hooks/Hooks";
import Link from "next/link";
import { useCallback, useEffect, useOptimistic, useRef, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { Drawing } from "@/components/brand/Drawing";
import { ReplyExtras } from "@/components/live/ReplyExtras";
import { DrawnCheck, Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { Wordmark } from "@/components/brand/Wordmark";
import { Empty, List, ListRow } from "@/components/client/ui/Ui";
import { I } from "@/components/client/icons";
import type { Today } from "@/server/live/client";
import type { Motivation } from "@/server/live/motivation";
import type { MyGame } from "@/server/live/game";
import { HabitRing, LevelBar, PointsFlights, useSeenBadges, type Flight } from "@/components/client/game/Game";
import { habitTick, levelName, POINTS } from "@/domain/engagement/game";
import { saveDailyAction, setHabitAction } from "@/server/actions/client";
import type { MyDaily } from "@/server/live/daily";
import { DailyQuestionsCard } from "@/components/client/DailyQuestions";
import { FoodBars } from "@/components/client/FoodBars";
import { dayTypeFor } from "@/domain/nutrition/food-left";
import { habitDoneBy, weekdayOf, type HabitDef } from "@/domain/coaching/plans";
import { HABIT_MAX, habitBoxText, habitStep, parseHabitNumber, stepHabit } from "@/domain/coaching/habit-step";
import "@/components/client/today.css";
import { MovedUpNote } from "@/components/live/MovedUpNote";
import { PushAuto } from "@/components/live/PushAuto";
import { InstallRow } from "@/components/live/InstallApp";

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

const fmtNum = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

/**
 * A habit with a number: steps against a target, or a weigh-in written down. The box starts from the
 * last number they wrote (not saved for today until they tap), − and + nudge it by a sensible step,
 * and Save (or Enter) saves it in one tap. Typing then leaving the box saves too. The box ticks itself
 * once the number counts. A weigh-in is only a number: no praise, nothing compared.
 */
function HabitNumber({ def, on, value, last, onSave }: { def: HabitDef; on: boolean; value: number | null; last: number | null; onSave: (v: number | null, el: HTMLElement) => void }) {
  const { emit } = useFeedback();
  const [buf, setBuf] = useState(habitBoxText(value ?? last));
  const [err, setErr] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // typed into since the last save (leaving the box saves only then), and the last number sent, so a
  // second tap before the first lands never saves it twice
  const typed = useRef(false);
  const sent = useRef<number | null | undefined>(undefined);
  const step = habitStep(def);
  const cur = parseHabitNumber(buf);
  // something in the box that isn't today's saved number: the last one carried over, or a change
  const unsaved = cur !== value && !(cur == null && value == null);
  const save = (tap: boolean) => {
    const v = parseHabitNumber(buf);
    if (v != null && !(Number.isFinite(v) && v >= 0 && v <= HABIT_MAX)) { if (tap) emit("warning"); setErr("That number doesn't look right."); return; }
    setErr(null);
    typed.current = false;
    if (v === value || (sent.current !== undefined && v === sent.current)) return;
    sent.current = v;
    // when the tick doesn't change, mark() plays nothing, so the tap gets its own small confirm
    if (tap && on === habitDoneBy(def, v)) emit("confirm");
    onSave(v, row.current ?? document.body);
  };
  const nudge = (dir: 1 | -1) => {
    emit("selection"); // in the tap
    const now = cur != null && Number.isFinite(cur) ? cur : null;
    setBuf(habitBoxText(stepHabit(now, dir, step, last ?? (def.kind === "target" ? def.target ?? null : null))));
    setErr(null);
  };
  const hint = def.detail ?? (def.kind === "target" ? `Target ${fmtNum(def.target ?? 0)} ${def.unit ?? ""}`.trim() : null);
  const unitWord = def.unit ? ` ${def.unit}` : "";
  return (
    <div ref={row} className={`habit habit-n ${on ? "on" : ""}`}>
      <span className="box" aria-hidden><DrawnCheck done={on} size={18} stroke={3} /></span>
      <label htmlFor={`hn-${def.id}`}>
        <span className="ht" style={{ display: "block" }}>{def.label}</span>
        {hint && <span className="hd" style={{ display: "block" }}>{hint}</span>}
        {err && <span className="hd hn-err" role="alert" style={{ display: "block" }}>{err}</span>}
      </label>
      <span className="hn-box">
        <button type="button" className="hn-step" aria-label={`${fmtNum(step)}${unitWord} less`} onMouseDown={(e) => e.preventDefault()} onClick={() => nudge(-1)}>−</button>
        <input ref={input} id={`hn-${def.id}`} className="num" inputMode="decimal" enterKeyHint="done" autoComplete="off" value={buf} placeholder="–"
          aria-label={`${def.label}${def.unit ? ` in ${def.unit}` : ""}`} onChange={(e) => { setBuf(e.target.value); typed.current = true; }}
          onBlur={() => { if (typed.current) save(false); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(true); e.currentTarget.blur(); } }} />
        <button type="button" className="hn-step" aria-label={`${fmtNum(step)}${unitWord} more`} onMouseDown={(e) => e.preventDefault()} onClick={() => nudge(1)}>+</button>
        {def.unit && <span className="hn-unit">{def.unit}</span>}
        {unsaved && (
          // pressing it doesn't take the focus first, so leaving the box can't save it a second time
          <button type="button" className="btn btn-accent btn-sm hn-save" aria-label={`Save ${def.label}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { save(true); input.current?.blur(); }}>Save</button>
        )}
      </span>
    </div>
  );
}

/** Rhys's reply on Today: three lines, then "Read more" if there's more to it. */
function ReplyText({ text }: { text: string }) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(text.length > 160 || text.split("\n").length > 3);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  return (
    <>
      <p ref={ref} className={`lv-reply-t${open ? "" : " clamp"}`}>{text}</p>
      {(long || open) && (
        <button type="button" className="lv-more" aria-expanded={open} onClick={() => { emit("selection"); setOpen(!open); }}>{open ? "Show less" : "Read more"}</button>
      )}
    </>
  );
}

export function LiveToday({ t, news, booking, unread = 0, m, g, owner, wrapped, trainingDays = [], intake = false, asks = 0, daily = null, movedUp = null, vapidKey = "" }: { t: Today; vapidKey?: string; daily?: MyDaily | null; movedUp?: { id: string; text: string } | null; news?: { id: string; title: string; pinned: boolean } | null; booking?: { bookable: boolean; next: { date: string; start: string; name: string } | null }; unread?: number; m?: Motivation; g?: MyGame; owner?: string; wrapped?: string | null; trainingDays?: number[]; intake?: boolean; asks?: number }) {
  const { emit, celebrate } = useFeedback();
  const [, start] = useSafeTransition();
  const [habits, setOptimistic] = useOptimistic(t.habits, (cur, upd: { id: string; done: boolean; value?: number | null }) => cur.map((h) => (h.def.id === upd.id ? { ...h, done: upd.done, ...(upd.value !== undefined ? { value: upd.value } : {}) } : h)));
  // points shown on the bar, and points including any still flying towards it
  const [points, setPoints] = useState(g?.level.points ?? 0);
  const pending = useRef(g?.level.points ?? 0);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [closedKey, setClosedKey] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const { seen } = useSeenBadges(owner ?? "");
  const fresh = seen && g ? g.badges.filter((b) => b.earnedOn && !seen.has(b.id)).length : 0;

  const toggle = (id: string, was: boolean, el: HTMLElement) => mark(id, was, !was, el, null);
  /** a number typed into a habit (steps, a weigh-in): whether it counts is worked out the same way the server does */
  const typed = (def: HabitDef, was: boolean, value: number | null, el: HTMLElement) => mark(def.id, was, habitDoneBy(def, value), el, value);
  const mark = (id: string, was: boolean, on: boolean, el: HTMLElement, value: number | null) => {
    if (on === was) {
      start(async () => {
        setOptimistic({ id, done: on, value });
        await setHabitAction(id, on, value);
      });
      return;
    }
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
      setOptimistic({ id, done: on, value });
      await setHabitAction(id, on, value);
    });
  };
  const land = useCallback((fid: number) => {
    setFlights((f) => f.filter((x) => x.id !== fid));
    setPoints(pending.current);
  }, []);
  const levelUp = useCallback((n: number) => celebrate({ level: 4, moment: "levelUp", eyebrow: "Level up", title: `Level ${n}`, detail: levelName(n), haptic: false }), [celebrate]);
  const done = habits.filter((h) => h.done).length;
  const w = t.active ?? t.next;
  // a rest day is one they didn't pick as a training day (only once they've picked some)
  const restToday = !t.active && !t.doneToday && trainingDays.length > 0 && !trainingDays.includes(weekdayOf(t.today));
  const foodDay = t.targets ? dayTypeFor({ targets: t.targets, weekday: weekdayOf(t.today), trainingDays, trainedToday: !!(t.doneToday || t.active) }) : null;
  const eaten = { kcal: t.foodToday?.kcal ?? 0, proteinG: t.foodToday?.proteinG ?? 0, carbsG: t.foodToday?.carbsG ?? 0, fatG: t.foodToday?.fatG ?? 0 };
  // the check-in jumps up under the session on the day it's due, and stays there until it's sent
  const ciPinned = t.checkin.state === "due" || t.checkin.state === "late";
  const canBook = !!booking && (!!booking.next || booking.bookable);
  /*
   * Today, in this order on a phone, so the main jobs sit above the fold: 1 today's workout, 2 a row
   * of quick jobs (add food, log cardio, book), 3 habits (the weigh-in too), 4 Rhys's daily
   * questions, 5 food left, 6 check-in and Rhys's reply (straight under the workout when it's due or
   * late), 7 this week, 8 one line of progress, 9 what Rhys has asked or sent. Each card links to its
   * home tab; nothing here repeats a full section. Other branches' mounts sit where they were:
   * ReplyExtras (Loom) inside the reply, per-client habits in the habits list, Team wins after the
   * latest PR, the Proof ask above the From Rhys list, the intake Q&A after news.
   */
  const checkinCard = (t.checkin.state !== "none" || t.reply) && (
    <>
      <div className="sec-gap" />
      <section className="section" aria-label="Check-in">
        <List>
          {t.checkin.state !== "none" && (
            <ListRow href="/app/check-in" title="Weekly check-in"
              sub={t.checkin.state === "sent" ? "Sent this week. Nice one." : t.checkin.state === "upcoming" ? `Due ${longDate(t.checkin.dueOn!)} · about ${t.checkin.minutes} min` : t.checkin.state === "due" ? `Due today · about ${t.checkin.minutes} min` : "Still to do. Send it when you can."} />
          )}
          {t.reply && (
            <section className="paper-note lv-reply" aria-label="Rhys's reply">
              <div className="pr" />
              <div>
                <div className="pl">Rhys · your check-in</div>
                {t.reply.text && <ReplyText text={t.reply.text} />}
                <ReplyExtras x={t.reply.extras} />
              </div>
            </section>
          )}
        </List>
      </section>
    </>
  );
  return (
    <ClientShell active="today" live wide>
      <header className="app-top">
        <Wordmark height={22} />
        <div className="right">
          <Link href="/app/reminders" className="icon-btn" aria-label={unread ? `Reminders, ${unread} new` : "Reminders"}>
            <I.bell />
            {unread > 0 && <span className="dot" />}
          </Link>
          <Link href="/app/account" className="avatar" aria-label="Your account">{t.name.slice(0, 1).toUpperCase()}</Link>
        </div>
      </header>

      {/* moved up a tier: one plain line, once. Their new check-in and habits are already theirs */}
      {movedUp && <div className="section" style={{ paddingBottom: 12 }}><MovedUpNote id={movedUp.id} text={movedUp.text} /></div>}
      {vapidKey && <div className="section"><PushAuto vapidKey={vapidKey} who="client" /></div>}
      {t.status === "paused" && <div className="section"><img className="look-ph" src="/look/photo-rest-bench.webp" alt="" width={800} height={1000} loading="lazy" /><Empty>Your coaching&apos;s paused. Everything you&apos;ve logged is still here, and it all comes back when Rhys restarts it.</Empty></div>}

      {/* on a laptop: two columns of cards, the session and the day's jobs first (layout.css); on a
          phone the same order, one under the other */}
      <div className="dash cl-today">
      <div className="dash-col">
      {/* 1. today's workout, or a rest day */}
      <section className="hero" aria-label="Today's session" data-tour="today">
        {t.doneToday && !t.active && <Drawing name="notebook" size={80} className="hero-drawing" />}
        <div className="label">{longDate(t.today)}</div>
        {t.doneToday && !t.active ? (
          <>
            <h1 className="d-xxl hero-title">Done today</h1>
            <div className="hero-sub">{t.doneToday.title} is logged. Rhys can see it.</div>
          </>
        ) : restToday && w ? (
          <>
            <h1 className="d-xxl hero-title">Rest day</h1>
            <div className="hero-sub">Rest is part of the plan. Next up is {w.title}.</div>
            <div className="hero-foot" style={{ marginTop: 16 }}>
              <Link className="btn btn-line btn-lg btn-block" href={`/app/workout/${t.next!.id}`} style={{ textDecoration: "none" }}>Start {w.title}</Link>
            </div>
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

      {/* the check-in, pinned here while it's due or late */}
      {ciPinned && checkinCard}

      {/* 2. the day's quick jobs, one tap to each */}
      {t.status !== "paused" && (
        <>
          <div className="sec-gap" />
          <nav className="lv-quick" aria-label="Quick jobs">
            {t.targets && <Link href="/app/food?add=1" className="lv-qchip"><I.plus size={16} /> Add food</Link>}
            <Link href="/app/cardio" className="lv-qchip"><I.timer size={16} /> Log cardio</Link>
            {canBook && <Link href="/app/book" className="lv-qchip"><I.calClock size={16} /> Book</Link>}
          </nav>
        </>
      )}

      {/* 3. habits to tick: the tier's habits with Rhys's changes for this client already applied (getToday) */}
      {habits.length > 0 && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Daily habits" data-tour="habits">
            <div className="gm-ring-head">
              <HabitRing done={done} total={habits.length} closedKey={closedKey} />
              <div>
                <span className="label">Daily habits</span>
                <span className={`gm-ring-say${done === habits.length ? " done" : ""}`} style={{ display: "block" }}>{done === habits.length ? "All done today. Ring closed." : `${habits.length - done} to tick · ${POINTS.habit} points each`}</span>
              </div>
            </div>
            <div className="habits">
              {habits.map(({ def, done: on, value, last }) => def.kind !== "tick" ? (
                <HabitNumber key={def.id} def={def} on={on} value={value} last={last} onSave={(v, el) => typed(def, on, v, el)} />
              ) : (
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
      {/* 4. Rhys's daily questions for their tier: no points, nothing counts toward anything */}
      {daily && t.status !== "paused" && (
        <>
          <div className="sec-gap" />
          <DailyQuestionsCard key={daily.today} questions={daily.questions} today={daily.today} yesterday={daily.yesterday} initial={daily.answers} save={saveDailyAction} />
        </>
      )}
      <PointsFlights flights={flights} onLand={land} />
      </div>

      <div className="dash-col">
      {/* 5. food left today: the two bars that matter most, through to Food */}
      {t.targets && foodDay && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Food today">
            <div className="sec-head"><span className="label">Food today · {foodDay === "training" ? "training day" : "rest day"}</span><Link href="/app/food?add=1">Add food</Link></div>
            <Link href="/app/food" className="fl-dash" aria-label="Food: see and add what you've eaten">
              <FoodBars target={t.targets[foodDay]} eaten={eaten} only={["kcal", "protein"]} compact />
            </Link>
          </section>
        </>
      )}

      {/* 6. the check-in, and Rhys's reply right under it */}
      {!ciPinned && checkinCard}

      {/* 7. this week */}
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
          {t.week.map((d, i) => {
            const isToday = d.date === t.today;
            const rest = !d.trained && trainingDays.length > 0 && !trainingDays.includes(i + 1);
            return (
              <div key={d.date} className={`day${d.trained ? " done" : ""}${isToday ? " today" : ""}${rest ? " rest" : ""}`} aria-current={isToday ? "date" : undefined}>
                <span className="dl">{DAYS[i]}</span>
                <span className="mk num" aria-label={`${longDate(d.date)}${isToday ? ", today" : ""}${d.trained ? ", trained" : rest ? ", rest day" : ""}`}>{d.trained ? <DrawnCheck done size={16} stroke={3} /> : Number(d.date.slice(8))}</span>
              </div>
            );
          })}
        </div>
        {m && m.weeksOnPlan > 0 && (
          <p className="t-xs muted lv-onplan"><b className="num">{m.weeksOnPlan}</b> {m.weeksOnPlan === 1 ? "week" : "weeks"} on plan since you started. A quiet week never takes one away.</p>
        )}
      </section>

      {/* 8. one line of progress: the level, the latest real record, and Team wins */}
      {/* always shown: Team wins has no gate of its own */}
      <div className="sec-gap" />
      <section className="section" aria-label="Progress">
        {g && (
          <LevelBar ref={bar} points={points} href="/app/badges" onLevelUp={levelUp}
            extra={fresh > 0 ? <span className="gm-chip">{fresh} new {fresh === 1 ? "badge" : "badges"}</span> : null} />
        )}
        {g && g.today > 0 && <p className="t-xs dim" style={{ margin: "8px 0 0" }}><b className="num">{g.today}</b> points today. Never for doing extra.</p>}
        <List>
          {m?.lastRecord && <ListRow href="/app/progress" eyebrow={`Latest PR · ${shortDate(m.lastRecord.date)}`} title={m.lastRecord.name} sub={m.lastRecord.text} />}
          <ListRow href="/app/team" title="Team wins" sub="What other people Rhys coaches have hit lately. No names." />
        </List>
        {wrapped && <WrappedLink name={wrapped} />}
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

      {/* 9. anything Rhys has asked or sent */}
      <div className="sec-gap" />
      <section className="section" aria-label="From Rhys">
        {asks > 0 && (
          <div className="lv-ask">
            <List>
              <ListRow href="/app/proof" eyebrow="Rhys has asked you something" title={asks === 1 ? "One quick ask" : `${asks} quick asks`} sub="Answer whenever suits. It's up to you." />
            </List>
          </div>
        )}
        <List>
          {news && <ListRow href={`/app/from-rhys?open=${news.id}`} eyebrow={news.pinned ? "From Rhys · pinned" : "New from Rhys"} title={news.title} />}
          {intake && <ListRow href="/app/questions" title="Answer Rhys's questions" sub="So Rhys knows where you're starting from. It saves as you go" />}
          <InstallRow />
          {booking && canBook && (
            <ListRow href="/app/book"
              title={booking.next ? `Next session: ${new Date(`${booking.next.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}, ${booking.next.start}` : "Book a session with Rhys"}
              sub={booking.next ? `${booking.next.name}. See your bookings or book another` : "Pick a day and a time that suits you"} />
          )}
          <ListRow href="/app/from-rhys" title="From Rhys" sub="Announcements, files and anything Rhys has noticed" />
          <ListRow href="/app/library" title="Library" sub="Rhys's guides and videos" />
        </List>
      </section>
      </div>
      </div>
      <div className="sec-gap" />
    </ClientShell>
  );
}
