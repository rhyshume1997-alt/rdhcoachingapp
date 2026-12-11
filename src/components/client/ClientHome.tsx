"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import { Wordmark } from "@/components/brand/Wordmark";
import { Drawing } from "@/components/brand/Drawing";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { AnimatedNumber, DrawnCheck, Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { kcal } from "@/domain/nutrition/macros";
import * as F from "@/prototype/fixtures";
import { DEMO_OWNER } from "@/prototype/demo";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { habitsForDay, planForClient, weekdayOf, type HabitDef } from "@/domain/coaching/plans";
import { openOfflineDB, type OfflineCheckin } from "@/lib/offline/db";
import { forClient, todayCard } from "@/domain/coaching/broadcasts";
import { useFromRhys, useReadIds } from "@/prototype/from-rhys-store";
import "./from-rhys.css";
import { useRouter } from "next/navigation";
import { Tour, TODAY_TOUR } from "./Tour";
import { markStep } from "./StartHere";
import { onboardingStatus } from "@/domain/coaching/onboarding";
import { useOnboarding } from "@/prototype/onboarding-store";
import { useBellDot } from "./Reminders";
import { DailyQuestionsCard } from "./DailyQuestions";
import { readDailyAnswers, saveDailyAnswers } from "@/prototype/daily-store";
import { answerableDays, cleanDaily } from "@/domain/coaching/daily-questions";

export type HomeState = "training" | "done" | "rest" | "behind";

export function ClientHome({ state, tour = false }: { state: HomeState; tour?: boolean }) {
  const router = useRouter();
  const [onb, setOnb, onbReady] = useOnboarding();
  const endTour = (done: boolean) => {
    const id = onb.steps.find((x) => x.kind === "tour")?.id;
    if (id) setOnb((x) => markStep(x, id, done ? "done" : "skip"));
    router.push("/client/start");
  };
  const [checkin, setCheckin] = useState<Pick<OfflineCheckin, "status" | "answers"> | null>(null);
  useEffect(() => {
    let alive = true;
    void openOfflineDB(DEMO_OWNER).checkins.where("dueOn").equals(F.checkIn.dueDate).first().then((c) => { if (alive && c) setCheckin(c); });
    return () => { alive = false; };
  }, []);
  const isRest = state === "rest";
  const day = isRest ? F.nutrition[1]! : F.nutrition[0]!;
  const week = state === "behind"
    ? F.week.map((d, i) => (i === 1 || i === 3 ? { ...d, state: "missed" as const } : d))
    : state === "done"
      ? F.week.map((d) => (d.state === "today" ? { ...d, state: "done" as const } : d))
      : state === "rest"
        ? F.week.map((d, i) => (i === 5 ? { ...d, label: "Rest", state: "rest" as const } : i === 6 ? { ...d, label: "Upper 3" } : d))
        : F.week;
  const doneCount = week.filter((d) => d.state === "done").length;
  const dueCount = week.filter((d) => d.state === "done" || d.state === "missed" || (d.state === "today" && state === "done")).length;

  return (
    <ClientShell active="today">
      <ProtoBar
        items={[
          { href: "/client?state=training", label: "Training day", current: state === "training" },
          { href: "/client?state=done", label: "Session done", current: state === "done" },
          { href: "/client?state=rest", label: "Rest day", current: state === "rest" },
          { href: "/client?state=behind", label: "Fallen behind", current: state === "behind" },
          { href: "/client/workout", label: "Active workout →" },
          { href: "/coach", label: "Coach workspace →" },
        ]}
      />

      <header className="app-top">
        <Wordmark height={20} />
        <div className="right">
          <ThemeToggle compact />
          <BellButton />
          <FromRhysButton />
          <Link href="/client/more" className="avatar" aria-label="Jamie Reid: more">JR</Link>
        </div>
      </header>

      {onbReady && !tour && <StartHereCard />}
      {onbReady && tour && <Tour steps={TODAY_TOUR} onDone={() => endTour(true)} onSkip={() => endTour(false)} />}

      <Link href="/client/roadmap" className="phase" data-tour="phase" aria-label="Current phase: see your roadmap" style={{ textDecoration: "none", color: "inherit" }}>
        <div>
          <div className="label accent">Growth · Block {F.client.phase.block} · Roadmap ›</div>
          <div className="d-s" style={{ marginTop: 6 }}>Saturday 5 December</div>
        </div>
        <div className="meta num">Week {F.client.phase.week} of {F.client.phase.weeks}</div>
        <div style={{ gridColumn: "1 / -1" }}>
          <ProgressBar value={F.client.phase.week} max={F.client.phase.weeks} height={3} label="Phase progress" />
        </div>
      </Link>

      <AnnouncementCard />
      {state === "training" && <TrainingHero />}
      {state === "done" && <DoneHero />}
      {state === "rest" && <RestHero />}
      {state === "behind" && <BehindHero />}

      <div className="sec-gap" />
      <section className="section" aria-label="This week">
        <div className="sec-head">
          <span className="label">This week</span>
          <span className="t-xs dim num">{state === "behind" ? "Pick it up from the next one" : `${doneCount} of ${dueCount} done · on plan`}</span>
        </div>
        <div className="week">
          {week.map((d, i) => (
            <div key={i} className={`day ${d.state}`} title={`${d.label}`}>
              <span className="dl">{d.d}</span>
              <span className="mk num" aria-label={`${d.label}, ${d.state}`}>
                {d.state === "done" ? <DrawnCheck done size={16} stroke={3} /> : d.state === "rest" ? "R" : d.date}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Today's targets" data-tour="targets">
        <div className="sec-head">
          <span className="label">{isRest ? "Rest day targets" : "Training day targets"}</span>
          <Link href="/client/food">Meal plan</Link>
        </div>
        <div className="facts">
          <div><div className="v num">{kcal(day).toLocaleString("en-GB")}</div><div className="k">kcal</div></div>
          <div><div className="v num">{day.proteinG}<small>g</small></div><div className="k">Protein</div></div>
          <div className="hl"><div className="v num">{day.carbsG}<small>g</small></div><div className="k">Carbs</div></div>
          <div><div className="v num">{day.fatG}<small>g</small></div><div className="k">Fat</div></div>
        </div>
        <div className="facts-note">
          {isRest ? "Carbs drop to 200g on rest days. Protein and fat stay the same." : "Carbs are up today because you train. Get most of them around the session."}
        </div>
      </section>

      <div className="sec-gap" />
      <Habits />
      <DemoDaily />

      <div className="sec-gap" />
      <section className="section" aria-label="Message from your coach">
        <div className="paper-note">
          <span className="pr" />
          <div>
            <div className="pl">{F.coachMessage.from} · {F.coachMessage.at}</div>
            <p>{F.coachMessage.body}</p>
            <div className="act"><Link href="/client/message">Reply</Link><Link href="/client/message">Voice note</Link></div>
          </div>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Coming up">
        <span className="label" style={{ display: "block", marginBottom: 12 }}>Coming up</span>
        <Link href="/client/check-in" className="row" style={{ textDecoration: "none" }}>
          <div>
            <div className="rt">Weekly check-in</div>
            <div className="rs">
              {checkin?.status === "submitted"
                ? <>Sent to Rhys · replies come in Messages</>
                : checkin
                  ? <>Due {F.checkIn.due} · started, saved on this phone</>
                  : <>Due {F.checkIn.due} · about {F.checkIn.minutes} minutes · photos optional</>}
            </div>
          </div>
          {checkin?.status === "submitted" ? <span className="chip calm">Sent</span> : <I.chevron />}
        </Link>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Progress">
        <div className="sec-head"><span className="label">Progress</span><Link href="/client/progress">Since you started</Link></div>
        <div className="milestone">
          <div className="top">
            <span className="d-s">100 sessions with RDH</span>
            <span className="num t-s muted"><b style={{ color: "var(--ink)" }}>{F.client.sessionsCompleted + (state === "done" ? 1 : 0)}</b>/100</span>
          </div>
          <ProgressBar value={F.client.sessionsCompleted + (state === "done" ? 1 : 0)} max={100} label="Sessions toward 100" />
        </div>
        {F.recentWins.map((w) => (
          <div className="win" key={w.text}>
            <span className={`chip ${w.kind === "PR" ? "solid" : "accent"}`}>{w.kind}</span>
            <span>{w.text}</span>
            <span className="when">{w.when}</span>
          </div>
        ))}
      </section>
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}

/** What Rhys has sent that this client hasn't opened yet. */
function useUnread() {
  const [data, , hydrated] = useFromRhys();
  const [setup] = useCoachSetup();
  const [readIds] = useReadIds();
  const read = new Set(readIds);
  const mine = forClient(data, DEMO_CLIENT_ID, setup.clientTier[DEMO_CLIENT_ID]);
  const unread = [...mine.announcements, ...mine.wins].filter((x) => !read.has(x.id)).length;
  return { hydrated, unread, card: todayCard(mine.announcements, read) };
}

function FromRhysButton() {
  const { hydrated, unread } = useUnread();
  const n = hydrated ? unread : 0;
  return (
    <Link href="/client/coach" className="icon-btn" aria-label={n ? `From Rhys, ${n} new` : "From Rhys"}>
      <I.chat />
      {n > 0 && <span className="dot" />}
    </Link>
  );
}

function BellButton() {
  const dot = useBellDot();
  return (
    <Link href="/client/reminders" className="icon-btn" aria-label={dot ? "Reminders, new" : "Reminders"}>
      <I.bell />
      {dot && <span className="dot" />}
    </Link>
  );
}

/** The newest unread announcement (pinned first). Gone once it's been read. */
function AnnouncementCard() {
  const { hydrated, card } = useUnread();
  if (!hydrated || !card) return null;
  return (
    <Link href={`/client/coach?open=${card.id}`} className="ann-card" aria-label={`New from Rhys: ${card.title}`}>
      <span className="bar" />
      <span>
        <span className="label accent" style={{ display: "block" }}>From Rhys{card.pinned ? " · pinned" : ""}</span>
        <span className="at" style={{ display: "block" }}>{card.title}</span>
        <span className="ab">{card.body.split("\n")[0]}</span>
      </span>
      <span className="go">Read</span>
    </Link>
  );
}

function StartButton({ label = "Start session" }: { label?: string }) {
  const { emit } = useFeedback();
  return (
    <Link href="/client/workout" style={{ textDecoration: "none" }} onClick={() => emit("confirm")}>
      <motion.span className="btn btn-accent btn-lg btn-block" data-press="motion" whileTap={{ scale: 0.975 }} transition={spring.press}>
        {label} <I.arrow />
      </motion.span>
    </Link>
  );
}

/** Shown until the client has done Rhys's onboarding steps. */
function StartHereCard() {
  const [s] = useOnboarding();
  const st = onboardingStatus(s.steps, s.clients[DEMO_CLIENT_ID]);
  if (st.finished || st.total === 0) return null;
  return (
    <Link href="/client/start" className="st-card" aria-label={`Start here: ${st.done} of ${st.total} done`}>
      <div>
        <div className="label accent">Start here · {st.done} of {st.total}</div>
        <div className="t" style={{ marginTop: 4 }}>{st.next ? `Next: ${st.next.title}` : "Nearly there"}</div>
        <div className="s">A few quick things to get you set up.</div>
      </div>
      <span aria-hidden>›</span>
      <div className="bar"><ProgressBar value={st.done} max={st.total} height={3} label="Setup progress" /></div>
    </Link>
  );
}

function TrainingHero() {
  const w = F.workout;
  const top = w.exercises[0]!;
  return (
    <section className="hero" aria-label="Today's session" data-tour="today">
      <div className="label">Today's session</div>
      <h1 className="d-xl hero-title">{w.title}</h1>
      <div className="hero-sub">{w.subtitle}</div>
      <div className="hero-facts">
        <div><div className="v num">{w.exercises.length}</div><div className="k">exercises</div></div>
        <div><div className="v num">~{F.plannedMinutes}</div><div className="k">minutes</div></div>
        <div><div className="v num">80×8</div><div className="k">top set target</div></div>
      </div>
      <StartButton />
      <div className="hero-note">
        <span className="rule-accent" />
        <p><b style={{ color: "var(--ink)" }}>{top.ref.name}:</b> {top.note}</p>
      </div>
    </section>
  );
}

function DoneHero() {
  return (
    <section className="hero" aria-label="Session complete" data-tour="today">
      <Drawing name="notebook" size={80} className="hero-drawing" />
      <div className="label accent">Session complete · 10:42</div>
      <motion.h1 className="d-xl hero-title" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}>Upper 3. Done.</motion.h1>
      <div className="hero-sub">Two PRs. That's the week finished on plan.</div>
      <div className="hero-facts">
        <div><div className="v num"><AnimatedNumber value={58} /></div><div className="k">minutes</div></div>
        <div><div className="v num"><AnimatedNumber value={19} /></div><div className="k">working sets</div></div>
        <div><div className="v num accent"><AnimatedNumber value={2} /></div><div className="k">PRs</div></div>
      </div>
      <Link href="/client/workout/complete" className="btn btn-line btn-block" style={{ textDecoration: "none" }}>See your session</Link>
      <div className="hero-note">
        <span className="rule-accent" />
        <p>Rest day tomorrow. Hit your steps and eat your food, that's where the growing happens.</p>
      </div>
    </section>
  );
}

function RestHero() {
  return (
    <section className="hero" aria-label="Rest day" data-tour="today">
      <div className="label">Today</div>
      <h1 className="d-xl hero-title">Rest day</h1>
      <div className="hero-sub">No gym today. Get your steps in and eat your food.</div>
      <div className="hero-facts">
        <div><div className="v num">10k</div><div className="k">steps</div></div>
        <div><div className="v num">10</div><div className="k">min mobility</div></div>
        <div><div className="v num">8h</div><div className="k">sleep aim</div></div>
      </div>
      <div className="hero-note">
        <span className="rule-accent" />
        <p>Rest days keep your streak going. Next session: <b style={{ color: "var(--ink)" }}>Upper 3</b> tomorrow.</p>
      </div>
    </section>
  );
}

function BehindHero() {
  return (
    <section className="support" aria-label="Today" data-tour="today">
      <div className="label">Today's session</div>
      <h1 className="d-xl hero-title" style={{ marginTop: 8 }}>Upper 3</h1>
      <p>
        Busy week. It happens. Don't try to make the missed ones up, just get today done.
        There's a shorter version for weeks like this. Same top sets, fewer back-off sets, about 40 minutes.
      </p>
      <StartButton label="Start the 40 min version" />
      <div style={{ display: "flex", justifyContent: "center", marginTop: 10 }}>
        <Link href="/client/workout" className="btn btn-ghost" style={{ textDecoration: "none" }}>Full session instead</Link>
      </div>
    </section>
  );
}

// what the phone already knows today (synthetic): steps from the phone, the rest typed in
const TODAY_VALUES: Record<string, number> = { h_steps: F.targets.stepsToday, h_water: 1.5, h_sleep: 7.2 };
const TODAY_DETAIL: Record<string, string> = { h_weigh: "82.4kg logged 07:12" };

function Habits() {
  const { emit } = useFeedback();
  const [setup, , hydrated] = useCoachSetup();
  const plan = hydrated ? planForClient(setup, DEMO_CLIENT_ID) : null;
  const items = habitsForDay(plan?.habits?.body ?? [], weekdayOf(F.TODAY));
  const [done, setDone] = useState<Record<string, boolean>>({ h_weigh: true });
  const isDone = (h: HabitDef) => done[h.id] ?? (h.kind === "target" && (TODAY_VALUES[h.id] ?? 0) >= (h.target ?? Infinity));
  const count = items.filter(isDone).length;
  const toggle = (h: HabitDef) => {
    const was = isDone(h);
    emit(was ? "confirm" : "habitComplete");
    setDone((d) => ({ ...d, [h.id]: !was }));
  };
  if (!hydrated) return <section className="section" aria-label="Daily habits" style={{ minHeight: 220 }} />;
  if (items.length === 0) return null; // nothing set for today: no empty box to feel bad about
  return (
    <section className="section" aria-label="Daily habits" data-tour="habits">
      <div className="sec-head">
        <span className="label">Daily habits</span>
        <span className="t-xs muted num">
          <AnimatedNumber value={count} durationS={0.35} />/{items.length}
        </span>
      </div>
      <div className="habits">
        {items.map((h) => {
          const on = isDone(h);
          const value = TODAY_VALUES[h.id] ?? 0;
          const detail = (on && TODAY_DETAIL[h.id]) || h.detail;
          return (
            <Pressable key={h.id} className={`habit ${on ? "on" : ""}`} onClick={() => toggle(h)} aria-pressed={on} feedback={null} size="large">
              <motion.span className="box" animate={on ? { scale: [1, 1.18, 1] } : { scale: 1 }} transition={{ duration: 0.28 }}>
                <DrawnCheck done={on} size={18} stroke={3} />
              </motion.span>
              <span>
                <span className="ht" style={{ display: "block" }}>{h.label}</span>
                {detail && <span className="hd" style={{ display: "block" }}>{detail}</span>}
                {h.kind === "target" && (
                  <span className="hp" style={{ display: "block" }}>
                    <ProgressBar value={Math.min(value, h.target!)} max={h.target!} height={3} label={h.label} />
                  </span>
                )}
              </span>
              <AnimatePresence initial={false}>
                {h.kind === "target" ? (
                  <span className="hv num">{fmtTarget(value)} / {fmtTarget(h.target!)}{h.unit && h.unit.length <= 2 ? h.unit : ""}</span>
                ) : on ? (
                  <motion.span key="u" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="t-xs dim">Tap to undo</motion.span>
                ) : (
                  <span />
                )}
              </AnimatePresence>
            </Pressable>
          );
        })}
      </div>
    </section>
  );
}

/** Rhys's daily questions for the demo client's tier, saved in this browser only. */
function DemoDaily() {
  const [setup, , hydrated] = useCoachSetup();
  const daily = hydrated ? planForClient(setup, DEMO_CLIENT_ID)?.daily ?? null : null;
  const [today, yesterday] = answerableDays(F.TODAY);
  const save = useCallback(async (day: string, answers: Record<string, unknown>) => {
    const body = planForClient(setup, DEMO_CLIENT_ID)?.daily?.body;
    if (!body) return { ok: false };
    saveDailyAnswers({ ...readDailyAnswers(), [day]: cleanDaily(body, answers) });
    return { ok: true };
  }, [setup]);
  if (!daily || daily.body.questions.length === 0) return null;
  const stored = readDailyAnswers();
  return (
    <>
      <div className="sec-gap" />
      <DailyQuestionsCard key={daily.version} questions={daily.body.questions} today={today} yesterday={yesterday} save={save}
        initial={{ today: cleanDaily(daily.body, stored[today]), yesterday: cleanDaily(daily.body, stored[yesterday]) }}
        note="Demo: answers stay in this browser. Nothing goes to Rhys." />
    </>
  );
}

const fmtTarget = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 })}k` : n.toLocaleString("en-GB"));
