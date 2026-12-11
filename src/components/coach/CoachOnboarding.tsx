"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./plans.css";
import "./onboarding.css";
import { CoachRail } from "./CoachRail";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import {
  activeSteps, BUILT_IN, INVITE_DAYS, inviteState, makeInviteCode, onboardingStatus, stepProblems, videoLabel, videoProblems, type OnboardingStep,
} from "@/domain/coaching/onboarding";
import { moveItem } from "@/domain/coaching/plans";
import { coachClients } from "@/prototype/fixtures";
import { resetOnboarding, useOnboarding } from "@/prototype/onboarding-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";

export type OnbTab = "clients" | "steps";
const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Rhys sets up how new clients get started: the steps for everyone, and a video, note and invite per client. */
export function CoachOnboarding({ clientId, tab }: { clientId: string; tab: OnbTab }) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const go = (c: string, t: OnbTab) => router.replace(`/coach/onboarding?client=${c}&tab=${t}`);
  return (
    <div className="cw cs cu cp co">
      <CoachRail current="onboarding" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">New clients</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Onboarding</h1>
            <div className="sub">How someone gets started: your video, your note, and a few steps that walk them round the app.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetOnboarding(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        <div className="cs-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "clients"} onClick={() => go(clientId, "clients")}>Clients</button>
          <button role="tab" aria-selected={tab === "steps"} onClick={() => go(clientId, "steps")}>Steps for everyone</button>
        </div>
        {tab === "clients" ? <Clients clientId={clientId} onPick={(c) => go(c, "clients")} flash={flash} /> : <Steps flash={flash} />}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

function Clients({ clientId, onPick, flash }: { clientId: string; onPick: (c: string) => void; flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const [s, setS, hydrated] = useOnboarding();
  const [setup] = useCoachSetup();
  const [now] = useState(() => new Date().toISOString());
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const sorted = [...coachClients].sort((a, b) => rank(onboardingStatus(s.steps, s.clients[a.id]).label) - rank(onboardingStatus(s.steps, s.clients[b.id]).label));
  const client = coachClients.find((c) => c.id === clientId) ?? sorted[0]!;
  const first = client.name.split(" ")[0]!;
  const c = s.clients[client.id] ?? { done: {} };
  const st = onboardingStatus(s.steps, c);
  const inv = inviteState(c, now);
  const set = (patch: Partial<typeof c>) => setS((x) => ({ ...x, clients: { ...x.clients, [client.id]: { ...(x.clients[client.id] ?? { done: {} }), ...patch } } }));
  const link = c.invite ? `${typeof window === "undefined" ? "" : window.location.origin}/join/${c.invite.code}` : "";
  const vp = videoProblems(c.welcomeVideoUrl ?? "");
  const tier = setup.tiers.find((t) => t.id === setup.clientTier[client.id])?.name;

  const invite = () => {
    const code = makeInviteCode((n) => crypto.getRandomValues(new Uint8Array(n)));
    const sent = new Date();
    set({ invite: { code, sentAt: sent.toISOString(), expiresAt: new Date(sent.getTime() + INVITE_DAYS * 86_400_000).toISOString() } });
    emit("success");
    flash(`Invite link ready for ${first}. Copy it into a message.`);
  };

  return (
    <div className="co-cols">
      <section aria-label="Clients" className="co-list">
        <ul>
          {sorted.map((x) => {
            const xs = onboardingStatus(s.steps, s.clients[x.id]);
            return (
              <li key={x.id}>
                <button aria-current={x.id === client.id ? "true" : undefined} onClick={() => onPick(x.id)}>
                  <span className="n">{x.name}</span>
                  <span className={`co-st ${xs.finished ? "ok" : ""}`}>{xs.label}</span>
                  {!xs.finished && xs.total > 0 && s.clients[x.id]?.invite?.acceptedAt && <span className="co-bar"><span style={{ width: `${(xs.done / xs.total) * 100}%` }} /></span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label={`${first}'s onboarding`} className="co-detail">
        <div className="co-dh">
          <div>
            <h2 className="d-l" style={{ margin: 0 }}>{client.name}</h2>
            <div className="t-s muted">{tier ?? "No tier"} · {st.label}</div>
          </div>
          {client.id === DEMO_CLIENT_ID && <Link href="/client/start" className="btn btn-line" style={{ textDecoration: "none" }}>See it as {first} →</Link>}
        </div>

        <div className="co-block">
          <div className="label">1 · Invite</div>
          {inv === "none" || inv === "expired" ? (
            <>
              <p className="t-s muted" style={{ margin: "6px 0 10px" }}>{inv === "expired" ? "The last link ran out. Make a new one." : `${first} gets their own login from this link. It works once and lasts ${INVITE_DAYS} days.`}</p>
              <div className="co-row">
                <label className="cs-field" style={{ flex: 1 }}><span>Their email</span><input type="email" value={c.email ?? ""} onChange={(e) => set({ email: e.target.value })} placeholder="name@example.com" /></label>
                <Pressable className="btn btn-accent" feedback={null} disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email ?? "")} onClick={invite}>Make invite link</Pressable>
              </div>
            </>
          ) : inv === "live" ? (
            <>
              <div className="co-link">
                <code aria-label="Invite link">{link}</code>
                <button className="btn btn-line" onClick={() => { emit("selection"); Promise.resolve(navigator.clipboard?.writeText(link)).then(() => flash("Copied."), () => flash("Couldn't copy. Press and hold the link to copy it.")); }}>Copy</button>
              </div>
              <p className="t-xs dim" style={{ margin: "6px 0 0" }}>For {c.email} · made {fmt(c.invite!.sentAt)} · runs out {fmt(c.invite!.expiresAt)}. Sending it by email from here comes with Phase 1; for now paste it into a message.</p>
              <button className="cs-link" onClick={invite}>Make a new link (the old one stops working)</button>
            </>
          ) : (
            <p className="t-s muted" style={{ margin: "6px 0 0" }}>Joined {fmt(c.invite!.acceptedAt!)}. They sign in with Face ID, fingerprint or an email link.</p>
          )}
        </div>

        <div className="co-block">
          <div className="label">2 · A video just for {first}</div>
          <label className="cs-field wide" style={{ marginTop: 8 }}><span>Loom, YouTube or Vimeo link</span>
            <input value={c.welcomeVideoUrl ?? ""} onChange={(e) => set({ welcomeVideoUrl: e.target.value })} placeholder="https://www.loom.com/share/…" />
          </label>
          {vp.length > 0 ? <p className="co-bad">{vp[0]}</p> : c.welcomeVideoUrl ? <p className="co-good">{videoLabel(c.welcomeVideoUrl)}. It plays on their first step after your general one, only when they tap.</p> : <p className="t-xs dim">Your general welcome goes on the &quot;Watch this first&quot; step in Steps for everyone. This one plays after it, just for {first}.</p>}
          <label className="cs-field wide" style={{ marginTop: 12 }}><span>A line from you, shown with it</span>
            <textarea rows={3} value={c.note ?? ""} onChange={(e) => set({ note: e.target.value })} placeholder={`${first}, welcome in. Watch the video, then have a look round. Any questions, message me.`} style={{ padding: 10, minHeight: 84 }} />
          </label>
        </div>

        <div className="co-block">
          <div className="label">3 · How far they&apos;ve got</div>
          <ol className="co-steps">
            {activeSteps(s.steps).map((x, i) => {
              const d = c.done[x.id];
              return (
                <li key={x.id} data-done={d ? "1" : undefined}>
                  <span className="num">{i + 1}</span>
                  <span>{x.title}</span>
                  <span className="t-xs dim">{d ? `Done ${fmt(d)}` : c.skipped?.[x.id] ? "Skipped for now" : "Not yet"}</span>
                </li>
              );
            })}
          </ol>
          {c.invite?.acceptedAt && !st.finished && <p className="t-xs dim" style={{ marginTop: 8 }}>{first} sees a Start here card on Today until it&apos;s done, and gets a nudge if it stalls (Automations).</p>}
        </div>
      </section>
    </div>
  );
}

const rank = (label: string) => (label.startsWith("Invited") ? 0 : /of \d+ steps/.test(label) ? 1 : label === "Not invited" ? 2 : 3);

function Steps({ flash }: { flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const [s, setS, hydrated] = useOnboarding();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const save = (steps: OnboardingStep[]) => setS((x) => ({ ...x, steps }));
  const patch = (id: string, p: Partial<OnboardingStep>) => save(s.steps.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return (
    <div className="co-stepsed">
      <p className="t-s muted" style={{ margin: "14px 0 4px" }}>Every new client gets these, in this order. Keep each one to a single thing in plain words. Changes show straight away for anyone who hasn&apos;t done that step.</p>
      <ol>
        {s.steps.map((x, i) => {
          const problems = stepProblems(x);
          return (
            <li key={x.id} className={x.on ? "" : "off"}>
              <div className="co-sh">
                <label className="cs-check"><input type="checkbox" checked={x.on} onChange={(e) => { emit("selection"); patch(x.id, { on: e.target.checked }); }} aria-label={`Use "${x.title}"`} /></label>
                <span className="num co-n">{i + 1}</span>
                <input className="co-title" aria-label="Step title" value={x.title} onChange={(e) => patch(x.id, { title: e.target.value })} />
                <span className="t-xs dim co-kind">{x.kind === "custom" ? "Your own step" : BUILT_IN[x.kind].can}</span>
                <div className="cs-acts">
                  <button disabled={i === 0} aria-label="Move up" onClick={() => save(moveItem(s.steps, i, i - 1))}>↑</button>
                  <button disabled={i === s.steps.length - 1} aria-label="Move down" onClick={() => save(moveItem(s.steps, i, i + 1))}>↓</button>
                  {x.kind === "custom" && <button onClick={() => { save(s.steps.filter((y) => y.id !== x.id)); flash("Step removed."); }}>Delete</button>}
                </div>
              </div>
              <div className="co-sb">
                <label className="cs-field wide"><span>What it says ({x.body.length}/160)</span><textarea rows={2} value={x.body} onChange={(e) => patch(x.id, { body: e.target.value })} style={{ padding: 10 }} /></label>
                <label className="cs-field wide"><span>{x.kind === "welcome" ? "Your general welcome video (everyone gets this)" : "Video for this step (optional)"}</span><input value={x.videoUrl ?? ""} onChange={(e) => patch(x.id, { videoUrl: e.target.value })} placeholder="https://www.loom.com/share/…" /></label>
                {problems.length > 0 && <ul className="cu-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              </div>
            </li>
          );
        })}
      </ol>
      <button className="cs-addsec" onClick={() => { save([...s.steps, { id: `s_${Date.now().toString(36)}`, kind: "custom", title: "One more thing", body: "", on: true }]); emit("selection"); }}>+ Add your own step</button>
      <p className="t-xs dim" style={{ marginTop: 10 }}>Ideas: &quot;Book your first call&quot;, &quot;Read the gym etiquette PDF&quot;, &quot;Join the group chat&quot;. Add a short Loom to any step and it plays inside it.</p>
    </div>
  );
}
