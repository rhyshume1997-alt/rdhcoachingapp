"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { DemoPlayer } from "./DemoPlayer";
import "./onboarding.css";
import "./workout.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { Drawing } from "@/components/brand/Drawing";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { DrawnCheck, Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { activeSteps, detectPlatform, INSTALL_STEPS, onboardingStatus, type OnboardingStep } from "@/domain/coaching/onboarding";
import { DAY_LONG, planForClient } from "@/domain/coaching/plans";
import * as F from "@/prototype/fixtures";
import { useOnboarding, type OnboardingState } from "@/prototype/onboarding-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { useReminderPrefs } from "@/prototype/automations-store";
import { PhoneNotifications } from "./Reminders";
import { BackLink } from "@/components/ui/BackLink";

const ME = DEMO_CLIENT_ID;

/** Mark a step done (or skipped for now). Finishing the last one stamps the whole thing done. */
export function markStep(s: OnboardingState, id: string, how: "done" | "skip"): OnboardingState {
  const c = s.clients[ME] ?? { done: {} };
  const now = new Date().toISOString();
  const next = how === "done"
    ? { ...c, done: { ...c.done, [id]: now }, skipped: Object.fromEntries(Object.entries(c.skipped ?? {}).filter(([k]) => k !== id)) }
    : { ...c, skipped: { ...(c.skipped ?? {}), [id]: now } };
  const live = activeSteps(s.steps);
  if (!next.finishedAt && live.length && live.every((x) => next.done[x.id])) next.finishedAt = now;
  return { ...s, clients: { ...s.clients, [ME]: next } };
}

/** The first few minutes: one thing at a time, set up by Rhys. */
export function StartHere() {
  const router = useRouter();
  const { emit } = useFeedback();
  const [s, setS, hydrated] = useOnboarding();
  const me = s.clients[ME];
  const steps = activeSteps(s.steps);
  const st = onboardingStatus(s.steps, me);
  const [open, setOpen] = useState<string | null>(null);
  const current = open ?? st.next?.id ?? null;
  const name = me?.profile?.name ?? F.client.firstName;

  const finish = (id: string, how: "done" | "skip" = "done") => {
    setS((x) => markStep(x, id, how));
    setOpen(null);
  };

  return (
    <ClientShell active="today" hideTabs>
      <ProtoBar items={[{ href: "/join/k7m2q9w4xh3p", label: "← The invite link" }, { href: "/client", label: "Today" }, { href: "/coach/onboarding", label: "Rhys sets it up →" }]} />
      <BackLink href="/client" label="Today" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      {!hydrated ? <div style={{ minHeight: 600 }} /> : (
        <>
          <section className="st-head">
            <Drawing name="trainers" size={96} className="st-drawing" />
            <div className="label accent">Start here</div>
            <h1 className="d-xl">{st.finished ? `You're set, ${name}.` : `Hi ${name}.`}</h1>
            <p className="st-sub">{st.finished ? "That's everything. Rhys can see you're in." : "A few quick things and you're ready. One at a time, no rush. You can't break anything."}</p>
            <div className="st-prog">
              <div><ProgressBar value={st.done} max={st.total} height={4} label="Setup progress" /></div>
              <span className="num">{st.done} of {st.total}</span>
            </div>
          </section>

          <ol className="st-list">
            {steps.map((step, i) => {
              const done = !!me?.done[step.id];
              const isOpen = current === step.id;
              const state = done ? "done" : isOpen ? "now" : "todo";
              return (
                <li key={step.id} className="st-step" data-state={state}>
                  <button className="st-row" aria-expanded={isOpen} onClick={() => { emit("selection"); setOpen(isOpen ? "" : step.id); }}>
                    <span className="st-num num" aria-hidden>{done ? <DrawnCheck done size={14} stroke={3} /> : i + 1}</span>
                    <span>
                      <span className="st-t" style={{ display: "block" }}>{step.title}</span>
                      <span className="st-s" style={{ display: "block" }}>{done ? "Done" : me?.skipped?.[step.id] ? "Skipped for now" : stepTime(step)}</span>
                    </span>
                    <span aria-hidden className="muted">{isOpen ? "−" : "+"}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div key="p" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring.snap} style={{ overflow: "hidden" }}>
                        <div className="st-panel">
                          <StepPanel step={step} state={s} done={done} onDone={() => finish(step.id)} onLater={() => finish(step.id, "skip")} onTour={() => router.push("/client?tour=1")} />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>

          {st.finished && (
            <motion.section className="st-done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring.reward}>
              <div className="label accent">All set up</div>
              <h2 className="d-l">Your first session&apos;s ready.</h2>
              <p className="st-sub">Open the app, start on Today, do what it says. Rhys will take it from there.</p>
              <Link href="/client" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none" }} onClick={() => emit("confirm")}>Go to Today</Link>
            </motion.section>
          )}
          <div style={{ height: 40 }} />
        </>
      )}
    </ClientShell>
  );
}

const stepTime = (s: OnboardingStep) => ({ welcome: "About 2 minutes", profile: "10 seconds", install: "10 seconds", reminders: "10 seconds", tour: "1 minute", practice: "20 seconds", checkin: "20 seconds", custom: "Quick one" })[s.kind];

function StepPanel({ step, state, done, onDone, onLater, onTour }: { step: OnboardingStep; state: OnboardingState; done: boolean; onDone: () => void; onLater: () => void; onTour: () => void }) {
  const me = state.clients[ME];
  const go = (label: string, extra?: React.ReactNode) => (
    <div className="st-go">
      {!done && <Pressable className="btn btn-accent btn-lg" feedback="confirm" onClick={onDone}>{label}</Pressable>}
      {done && <span className="t-s muted">Done. You can come back to this any time.</span>}
      {extra}
      {!done && <button className="st-later" onClick={onLater}>Later</button>}
    </div>
  );
  const extraVideo = step.kind !== "welcome" && step.videoUrl ? <DemoPlayer url={step.videoUrl} name={step.title} /> : null;

  switch (step.kind) {
    case "welcome":
      return (
        <>
          {me?.note && (
            <div className="paper-note"><span className="pr" /><div><div className="pl">From Rhys</div><p style={{ marginBottom: 0 }}>{me.note}</p></div></div>
          )}
          {step.videoUrl && (
            <div className="st-vid"><span className="label">How it all works</span><DemoPlayer url={step.videoUrl} name="Welcome from Rhys" /></div>
          )}
          {me?.welcomeVideoUrl && (
            <div className="st-vid"><span className="label accent">Just for you</span><DemoPlayer url={me.welcomeVideoUrl} name="Rhys's video for you" /></div>
          )}
          {!step.videoUrl && !me?.welcomeVideoUrl && <DemoPlayer name="Welcome from Rhys" empty="Rhys's welcome video goes here once it's added." />}
          {go(step.videoUrl && me?.welcomeVideoUrl ? "Watched them" : "Watched it")}
        </>
      );
    case "profile":
      return <ProfileStep body={step.body} done={done} onDone={onDone} />;
    case "install":
      return <InstallStep body={step.body} extra={extraVideo} done={done} onDone={onDone} onLater={onLater} />;
    case "reminders":
      return <RemindersStep body={step.body} extra={extraVideo} done={done} onDone={onDone} onLater={onLater} />;
    case "tour":
      return (
        <>
          <p>{step.body}</p>
          {extraVideo}
          <div className="st-go">
            <Pressable className="btn btn-accent btn-lg" feedback="confirm" onClick={onTour}>{done ? "Do it again" : "Start the tour"}</Pressable>
            {!done && <button className="st-later" onClick={onLater}>Later</button>}
          </div>
        </>
      );
    case "practice":
      return <PracticeStep body={step.body} extra={extraVideo} done={done} onDone={onDone} onLater={onLater} />;
    case "checkin":
      return <CheckinStep body={step.body} extra={extraVideo} go={go} />;
    default:
      return (<><p>{step.body}</p>{extraVideo}{go("Got it")}</>);
  }
}

function ProfileStep({ body, done, onDone }: { body: string; done: boolean; onDone: () => void }) {
  const [s, setS] = useOnboarding();
  const p = s.clients[ME]?.profile;
  const [name, setName] = useState(p?.name ?? F.client.firstName);
  const [units, setUnits] = useState<"kg" | "lb">(p?.units ?? "kg");
  const { emit } = useFeedback();
  const save = () => {
    if (!name.trim()) return;
    setS((x) => ({ ...x, clients: { ...x.clients, [ME]: { ...(x.clients[ME] ?? { done: {} }), profile: { name: name.trim(), units } } } }));
    onDone();
  };
  return (
    <>
      <p>{body}</p>
      <label className="st-field"><span>What should we call you?</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></label>
      <div className="st-field"><span>You lift in</span>
        <div className="seg" role="radiogroup" aria-label="Units" style={{ width: "fit-content" }}>
          {(["kg", "lb"] as const).map((u) => <button key={u} role="radio" aria-checked={units === u} onClick={() => { emit("selection"); setUnits(u); }} style={{ minWidth: 72, minHeight: 48, justifyContent: "center", fontSize: 15 }}>{u}</button>)}
        </div>
      </div>
      <div className="st-go"><Pressable className="btn btn-accent btn-lg" feedback="confirm" disabled={!name.trim()} onClick={save}>{done ? "Save" : "That's me"}</Pressable></div>
    </>
  );
}

const noop = () => () => {};
function InstallStep({ body, extra, done, onDone, onLater }: { body: string; extra: React.ReactNode; done: boolean; onDone: () => void; onLater: () => void }) {
  const platform = useSyncExternalStore(noop, () => detectPlatform(navigator.userAgent), () => "other" as const);
  const installed = useSyncExternalStore(noop, () => window.matchMedia("(display-mode: standalone)").matches, () => false);
  const [prompt, setPrompt] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setPrompt(e as Event & { prompt: () => Promise<void> }); };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (installed) return (<><p>You&apos;re already using the app from your home screen. Nice.</p>{!done && <div className="st-go"><Pressable className="btn btn-accent btn-lg" onClick={onDone}>Next</Pressable></div>}</>);
  return (
    <>
      <p>{body}</p>
      {extra}
      <div className="label">{platform === "ios" ? "On iPhone" : platform === "android" ? "On Android" : "On your phone"}</div>
      <ol className="st-ol">{INSTALL_STEPS[platform].map((x) => <li key={x}>{x}</li>)}</ol>
      <div className="st-go">
        {prompt && !done && <Pressable className="btn btn-line btn-lg" onClick={() => { void prompt.prompt(); }}>Install now</Pressable>}
        {!done ? <Pressable className="btn btn-accent btn-lg" feedback="confirm" onClick={onDone}>Done it</Pressable> : <span className="t-s muted">Done.</span>}
        {!done && <button className="st-later" onClick={onLater}>Later</button>}
      </div>
    </>
  );
}

function RemindersStep({ body, extra, done, onDone, onLater }: { body: string; extra: React.ReactNode; done: boolean; onDone: () => void; onLater: () => void }) {
  const [prefs, setPrefs] = useReminderPrefs();
  return (
    <>
      <p>{body}</p>
      {extra}
      <PhoneNotifications prefs={prefs} setPrefs={setPrefs} onOn={() => { if (!done) onDone(); }} demoNote="You can change them any time from the bell on Today." />
      <div className="st-go">
        {!done ? <Pressable className="btn btn-line btn-lg" onClick={onDone}>Done</Pressable> : <span className="t-s muted">Done.</span>}
        {!done && <button className="st-later" onClick={onLater}>Later</button>}
      </div>
    </>
  );
}

/** A pretend set with the real buttons. Nothing is saved. */
function PracticeStep({ body, extra, done, onDone, onLater }: { body: string; extra: React.ReactNode; done: boolean; onDone: () => void; onLater: () => void }) {
  const { emit } = useFeedback();
  const [kg, setKg] = useState(20);
  const [reps, setReps] = useState(10);
  const [logged, setLogged] = useState(false);
  return (
    <>
      <p>{body}</p>
      {extra}
      <div className="pr-box" aria-label="Practice set">
        <div className="pr-ex"><b>Goblet squat</b><span className="t-xs dim">Practice · not saved</span></div>
        <div className="pr-vals">
          <div className="pr-val">
            <button aria-label="Less weight" onClick={() => { emit("selection"); setKg((v) => Math.max(0, v - 2.5)); }}>−</button>
            <div className="v num">{kg}<small>kg</small></div>
            <button aria-label="More weight" onClick={() => { emit("selection"); setKg((v) => v + 2.5); }}>+</button>
          </div>
          <div className="pr-val">
            <button aria-label="Fewer reps" onClick={() => { emit("selection"); setReps((v) => Math.max(1, v - 1)); }}>−</button>
            <div className="v num">{reps}<small>reps</small></div>
            <button aria-label="More reps" onClick={() => { emit("selection"); setReps((v) => v + 1); }}>+</button>
          </div>
        </div>
        {logged ? (
          <motion.div className="pr-ok" role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}>
            <span className="ck"><DrawnCheck done size={22} stroke={3} /></span>
            <span>Logged. That&apos;s every set: check the numbers, do the reps, tap Log set.</span>
          </motion.div>
        ) : (
          <Pressable className="btn btn-accent btn-lg btn-block log-btn" feedback={null} onClick={() => { emit("setComplete"); setLogged(true); }}>Log set</Pressable>
        )}
      </div>
      <div className="st-go">
        {!done ? <Pressable className="btn btn-accent btn-lg" feedback="confirm" disabled={!logged} onClick={onDone}>{logged ? "Easy. Next" : "Tap Log set first"}</Pressable> : <span className="t-s muted">Done.</span>}
        {!done && <button className="st-later" onClick={onLater}>Later</button>}
      </div>
    </>
  );
}

function CheckinStep({ body, extra, go }: { body: string; extra: React.ReactNode; go: (label: string) => React.ReactNode }) {
  const [setup, , hydrated] = useCoachSetup();
  const plan = hydrated ? planForClient(setup, ME) : null;
  const t = plan?.checkin?.body;
  const qs = t ? t.sections.reduce((a, s) => a + s.questions.length, 0) : 0;
  const day = t ? DAY_LONG[t.dueDay - 1] : null;
  return (
    <>
      <p>{body}</p>
      {extra}
      {t && (
        <ol className="st-ol">
          <li>It&apos;s due every {day}. The app reminds you.</li>
          <li>{qs} questions. Most are a tap, a couple want a few words.</li>
          {t.photos.slots.length > 0 && <li>{t.photos.slots.length} photos, same spot and same light each time. They stay between you and Rhys.</li>}
          <li>Rhys reads every one and gets back to you.</li>
        </ol>
      )}
      {go("Got it")}
    </>
  );
}
