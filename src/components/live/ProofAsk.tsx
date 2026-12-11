"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { BackLink } from "@/components/ui/BackLink";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { I } from "@/components/client/icons";
import { Wordmark } from "@/components/brand/Wordmark";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { duration, ease } from "@/lib/motion/tokens";
import { isUsable, TESTIMONIAL_USES, USE_LABEL, WIN_USES, type ProofUse } from "@/domain/engagement/proof";
import { answerAskAction, changeUseAction } from "@/server/actions/proof";
import type { MyAsk } from "@/server/live/proof";
import "./proof.css";

/**
 * The client's side of Proof: what Rhys has asked, and what Rhys can use. Only their own asks
 * (RLS). Everyone gets the same words; a review ask never depends on how anyone's answered before.
 */

const PRESS = 0.97;
function Btn(p: ComponentProps<typeof motion.button>) {
  const reduce = useReducedMotion();
  const { emit } = useFeedback();
  return <motion.button {...p} data-press="motion" whileTap={reduce || p.disabled ? undefined : { scale: PRESS }} transition={{ duration: duration.fast, ease: ease.out }} onPointerDown={(e) => { emit("selection"); p.onPointerDown?.(e); }} />;
}

/** On Today: one card while Rhys is waiting on an answer. */
export function ProofAskCard({ n }: { n: number }) {
  if (n < 1) return null;
  return (
    <>
      <div className="sec-gap" />
      <section className="section" aria-label="Rhys has asked you something">
        <Link href="/app/proof" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <span>
            <span className="label accent" style={{ display: "block" }}>Rhys has asked you something</span>
            <span className="rt" style={{ display: "block", marginTop: 4 }}>{n === 1 ? "One quick ask" : `${n} quick asks`}</span>
            <span className="rs" style={{ display: "block" }}>Answer whenever suits. It&apos;s up to you.</span>
          </span>
          <I.chevron />
        </Link>
      </section>
    </>
  );
}

function Options({ label, uses, kind, value, onChange }: { label: string; uses: ProofUse[]; kind: "testimonial" | "win"; value: ProofUse | null; onChange: (u: ProofUse) => void }) {
  return (
    <div className="pfc-f">
      <span className="label" id={`pfl-${kind}-${label.length}`}>{label}</span>
      <div className="pfc-opts" role="radiogroup" aria-labelledby={`pfl-${kind}-${label.length}`}>
        {uses.map((u) => (
          <Btn key={u} type="button" role="radio" aria-checked={value === u} className="pfc-opt pf-btn" onClick={() => onChange(u)}>
            <span className="dot" aria-hidden />{USE_LABEL[kind][u]}
          </Btn>
        ))}
      </div>
    </div>
  );
}

const sentLine = (u: ProofUse) => (u === "first_name" ? "Rhys can use it with your first name." : u === "anonymous" ? "Rhys can use it, without your name." : u === "private" ? "It's just for Rhys." : "Rhys won't use it.");

function TestimonialAsk({ a, done }: { a: MyAsk; done: () => void }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [quote, setQuote] = useState("");
  const [stars, setStars] = useState<number | null>(null);
  const [use, setUse] = useState<ProofUse | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <article className="pfc-card" aria-label="A few words for Rhys">
      <span className="label accent">Rhys asked</span>
      <h2 className="d-s">A few words?</h2>
      <p className="t-s muted" style={{ margin: 0 }}>Rhys would like to hear how it&apos;s going. Say as much or as little as you like.</p>
      <div className="pfc-f">
        <label className="label" htmlFor={`q-${a.id}`}>What&apos;s changed since you started?</label>
        <textarea id={`q-${a.id}`} maxLength={600} value={quote} onChange={(e) => setQuote(e.target.value)} />
        <span className="pf-hint" style={{ margin: 0 }}>Leave out anything you&apos;d rather keep to yourself, like your weight.</span>
      </div>
      <div className="pfc-f">
        <span className="label" id={`s-${a.id}`}>Stars, if you want to</span>
        <div className="pfc-stars" role="radiogroup" aria-labelledby={`s-${a.id}`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Btn key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} className="pfc-star pf-btn" onClick={() => setStars(stars === n ? null : n)}>
              {stars != null && n <= stars ? "★" : "☆"}
            </Btn>
          ))}
        </div>
      </div>
      <Options label="Can Rhys use it?" uses={TESTIMONIAL_USES} kind="testimonial" value={use} onChange={setUse} />
      {error && <p className="pfc-err" role="alert">{error}</p>}
      <Btn type="button" className="btn btn-accent btn-lg btn-block pf-btn" style={{ marginTop: 18 }} disabled={pending} onClick={() => {
        if (!quote.trim()) { emit("warning"); setError("Write a few words first."); return; }
        if (!use) { emit("warning"); setError("Pick what Rhys can do with it."); return; }
        emit("confirm");
        start(async () => {
          const r = await answerAskAction(a.id, { quote, stars, use });
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          toast({ title: "Sent to Rhys", body: sentLine(use) });
          done();
        });
      }}>{pending ? "Sending…" : "Send to Rhys"}</Btn>
    </article>
  );
}

function WinAsk({ a, done }: { a: MyAsk; done: () => void }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [use, setUse] = useState<ProofUse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const w = a.win!;
  return (
    <article className="pfc-card" aria-label="A win Rhys would like to share">
      <span className="label accent">Rhys asked</span>
      <h2 className="d-s">Can Rhys share this?</h2>
      <p className="t-s muted" style={{ margin: 0 }}>Rhys would like to share this win:</p>
      <div className="paper-note pfc-win">
        <div className="pr" />
        <div>
          <div className="pl">{w.title}</div>
          <div className="big">{w.from ? `${w.from} → ${w.big}` : w.big}</div>
          <p style={{ margin: "6px 0 0" }}>{w.detail}</p>
        </div>
      </div>
      <p className="pf-hint">Only this. Your weight, photos and food never go on anything Rhys shares.</p>
      <Options label="Share it" uses={WIN_USES} kind="win" value={use} onChange={setUse} />
      {error && <p className="pfc-err" role="alert">{error}</p>}
      <Btn type="button" className="btn btn-accent btn-lg btn-block pf-btn" style={{ marginTop: 18 }} disabled={pending} onClick={() => {
        if (!use) { emit("warning"); setError("Pick one."); return; }
        emit("confirm");
        start(async () => {
          const r = await answerAskAction(a.id, { use });
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          toast({ title: "Sent to Rhys", body: sentLine(use) });
          done();
        });
      }}>{pending ? "Sending…" : "Send answer"}</Btn>
    </article>
  );
}

/**
 * A Google review: the link and a way to clear the card. The same words for everyone. Google's
 * rules ban review gating, so this never asks how happy someone is first.
 */
function ReviewAsk({ a, done }: { a: MyAsk; done: () => void }) {
  const [pending, start] = useSafeTransition();
  const clear = () => start(async () => { await answerAskAction(a.id, {}); done(); });
  return (
    <article className="pfc-card" aria-label="A Google review for Rhys">
      <span className="label accent">Rhys asked</span>
      <h2 className="d-s">A Google review?</h2>
      <p className="t-s muted" style={{ margin: 0 }}>If you&apos;ve a minute, a review on Google helps other people find Rhys. Say whatever you think.</p>
      <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
        {a.reviewUrl && (
          <a className="btn btn-accent btn-lg btn-block" href={a.reviewUrl} target="_blank" rel="noopener noreferrer" onClick={clear} style={{ textDecoration: "none" }}>Open Google reviews</a>
        )}
        <Btn type="button" className="btn btn-ghost btn-block pf-btn" disabled={pending} onClick={clear}>Not now</Btn>
      </div>
    </article>
  );
}

function Answered({ a }: { a: MyAsk }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const router = useRouter();
  const [use, setUse] = useState<ProofUse | null>(a.use);
  const [pending, start] = useSafeTransition();
  const kind = a.kind as "testimonial" | "win";
  const uses = kind === "testimonial" ? TESTIMONIAL_USES : WIN_USES;
  const what = kind === "win" && a.win ? `${a.win.title}: ${a.win.from ? `${a.win.from} → ` : ""}${a.win.big}` : a.quote ?? "";
  return (
    <div className="pfc-done">
      <div className="t pf-quote">{kind === "testimonial" ? `"${what}"` : what}</div>
      <div className="s">{kind === "testimonial" ? "Your words" : "A win"} · {isUsable(use) ? "Rhys can use it" : "Rhys can't use it"}</div>
      <select aria-label={`What Rhys can do with ${kind === "testimonial" ? "your words" : "this win"}`} value={use ?? ""} disabled={pending} onChange={(e) => {
        const next = e.target.value as ProofUse;
        const before = use;
        setUse(next);
        emit("confirm");
        start(async () => {
          const r = await changeUseAction(a.id, next);
          if (!r.ok) { setUse(before); emit("warning"); toast({ title: "Didn't change", body: r.error }); return; }
          // Undo puts back what it was, through the same action (and the same consent record)
          toast({ title: "Changed", body: isUsable(next) ? sentLine(next) : "Rhys can't use it any more.", action: before ? { label: "Undo", onClick: () => {
            setUse(before);
            start(async () => {
              const u = await changeUseAction(a.id, before).catch(() => ({ ok: false as const, error: "Check your signal and try again." }));
              if (!u.ok) { setUse(next); toast({ title: "Couldn't undo that", body: u.error, tone: "problem" }); return; }
              toast({ title: "Put back", body: isUsable(before) ? sentLine(before) : "Rhys can't use it." });
              router.refresh();
            });
          } } : undefined });
          router.refresh();
        });
      }}>
        {uses.map((u) => <option key={u} value={u}>{USE_LABEL[kind][u]}</option>)}
      </select>
    </div>
  );
}

export function ProofAsks({ asks }: { asks: MyAsk[] }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [gone, setGone] = useState<string[]>([]);
  const open = asks.filter((a) => !a.answeredAt && !gone.includes(a.id));
  const answered = asks.filter((a) => a.answeredAt && a.kind !== "review");
  const done = (id: string) => { setGone((g) => [...g, id]); router.refresh(); };
  return (
    <ClientShell active="today" live>
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 6 }}>
        <BackLink href="/app/account" label="Your account" />
        <div className="label accent">Proof</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>What Rhys can use</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Rhys only uses your words or wins with a yes from you. Change your mind any time and Rhys stops using it.</p>
      </section>

      {open.map((a) => (
        <motion.section key={a.id} className="section" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: duration.base, ease: ease.out }}>
          {a.kind === "testimonial" ? <TestimonialAsk a={a} done={() => done(a.id)} /> : a.kind === "win" ? <WinAsk a={a} done={() => done(a.id)} /> : <ReviewAsk a={a} done={() => done(a.id)} />}
        </motion.section>
      ))}

      <div className="sec-gap" />
      <section className="section" aria-label="What you've answered">
        <div className="sec-head"><span className="label">What you&apos;ve answered</span></div>
        {answered.length ? answered.map((a) => <Answered key={a.id} a={a} />) : <p className="lv-empty">Nothing yet. When Rhys asks, it shows up here.</p>}
        <p className="pf-hint">Saying no to a win here takes it off Team wins too.</p>
        <Link href="/app/team" className="row" style={{ textDecoration: "none" }}>
          <span>
            <span className="rt" style={{ display: "block" }}>Team wins</span>
            <span className="rs" style={{ display: "block" }}>What you&apos;ve added, and whether the numbers show</span>
          </span>
          <I.chevron />
        </Link>
      </section>
      <div className="sec-gap" />
      <section className="section">
        <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to today</Link>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
