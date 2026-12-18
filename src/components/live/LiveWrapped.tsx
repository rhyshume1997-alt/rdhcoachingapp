"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CountUp } from "@/components/client/game/Game";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { curve, moment, tween } from "@/lib/motion/tokens";
import { Achievement } from "@/components/client/Achievement";
import { setText, type Wrapped, type WrappedCard } from "@/domain/engagement/hooks";
import "@/components/client/hooks/hooks.css";

/** one recap card sliding across after Next: a touch quicker than the everyday card move */
const slide = { in: { duration: moment.recap, ease: curve.inOut }, out: { duration: moment.recap * 0.8, ease: curve.inOut } };
function storyFor(c: WrappedCard, date: string) {
  switch(c.kind) {
    case "sessions": return {date,label:"Training",title:c.done + (c.done === 1 ? " session" : " sessions")};
    case "prs": return {date,label:"Personal records",title:c.count + (c.count === 1 ? " new best" : " new bests")};
    case "badges": return {date,label:"Milestones",title:c.titles.length + (c.titles.length === 1 ? " badge" : " badges")};
    case "jump": return {date,label:"Then and now",title:c.name,numbers:setText(c.then)+" to "+setText(c.now)};
    case "checkins": return {date,label:"Consistency",title:c.count+(c.count===1 ? " check-in" : " check-ins")};
  }
}

export function LiveWrapped({ w, next }: { w: Wrapped; next: string }) {
  const { emit, reduced } = useFeedback();
  const total = w.cards.length + 2; // intro, the cards, the end
  const [[i, dir], setAt] = useState<[number, number]>([0, 1]);
  /** keyboard steps jump straight to the card: nothing animates for a key press */
  const [byKey, setByKey] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const go = useCallback((d: number) => {
    setAt(([cur]) => {
      const n = Math.max(0, Math.min(total - 1, cur + d));
      return n === cur ? [cur, d] : [n, d];
    });
  }, [total]);
  const step = (d: number) => { if (i + d >= 0 && i + d < total) emit("selection"); setByKey(false); go(d); };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "ArrowRight") { setByKey(true); go(1); }
      if (e.key === "ArrowLeft") { setByKey(true); go(-1); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go]);

  const onDown = (e: React.PointerEvent) => { start.current = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: React.PointerEvent) => {
    const s = start.current; start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
  };

  const card = i === 0 ? "intro" : i === total - 1 ? "end" : w.cards[i - 1]!;
  const still = reduced || byKey;
  const enter = still ? { opacity: 0 } : { opacity: 0, x: dir * 48 };
  const leave = still ? { opacity: 0, transition: byKey ? tween.none.out : tween.fade.out } : { opacity: 0, x: dir * -48, transition: slide.out };

  return (
    <div className="hk-wr" role="region" aria-label={`Your ${w.name}`} aria-roledescription="carousel">
      <div className="hk-wr-bars" aria-hidden="true">
        {Array.from({ length: total }, (_, n) => (
          <span key={n}><motion.i initial={false} animate={{ scaleX: n <= i ? 1 : 0 }} transition={still ? tween.none.in : slide.in} /></span>
        ))}
      </div>
      <div className="hk-wr-top">
        <span className="label">{w.name} wrapped</span>
        <Link href={next} className="hk-wr-close" data-back="">Close</Link>
      </div>
      <div className="hk-wr-stage" onPointerDown={onDown} onPointerUp={onUp}>
        {card !== "end" && (
          <>
            <button type="button" className="hk-wr-nav prev" aria-label="Back" onClick={() => step(-1)} disabled={i === 0} />
            <button type="button" className="hk-wr-nav next" aria-label="Next" onClick={() => step(1)} />
          </>
        )}
        <AnimatePresence initial={false} mode="popLayout" custom={dir}>
          <motion.div key={i} className="hk-wr-card" aria-live="polite" initial={enter} animate={{ opacity: 1, x: 0 }} exit={leave} transition={byKey ? tween.none.in : reduced ? tween.fade.in : slide.in} style={{ pointerEvents: "none" }}>
            {card === "intro" ? (
              <>
                <div className="hk-wr-eyebrow">Your month</div>
                <div className="hk-wr-title">{w.name}</div>
                <p className="hk-wr-say">Tap or swipe to see what changed.</p>
              </>
            ) : card === "end" ? (
              <div style={{ pointerEvents: "auto" }}>
                <div className="hk-wr-eyebrow">That&apos;s {w.name}</div>
                <div className="hk-wr-title">What felt better?</div>
                <p className="hk-wr-say">Tell Rhys which part of your plan worked for you and where you’d like a hand.</p>
                <div className="hk-wr-end">
                  <Link className="week-return" href="/app/check-in">Check in with Rhys</Link>
                  <Link href={next} className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none" }}>Done</Link>
                  <button type="button" className="btn btn-line btn-block" onClick={() => step(-(total - 1))}>See it again</button>
                </div>
              </div>
            ) : <Card c={card} />}
          </motion.div>
        </AnimatePresence>
      </div>
      <footer className="recap-actions">
        <button type="button" disabled={!i} onClick={()=>step(-1)}>Previous</button>
        {card !== "intro" && card !== "end" ? <Achievement story={storyFor(card,w.name+" "+w.from.slice(0,4))} /> : <span>{i+1} of {total}</span>}
        <button type="button" disabled={i===total-1} onClick={()=>step(1)}>Continue</button>
      </footer>
    </div>
  );
}

function Card({ c }: { c: WrappedCard }) {
  switch (c.kind) {
    case "sessions":
      return (
        <>
          <div className="hk-wr-eyebrow">Sessions</div>
          <div className="hk-wr-big"><CountUp value={c.done} from={0} /> <small>of {c.planned}</small></div>
          <p className="hk-wr-say">{c.done >= c.planned ? "You completed every planned session." : "planned sessions complete. Which day worked best for you?"}</p>
        </>
      );
    case "prs":
      return (
        <>
          <div className="hk-wr-eyebrow">Personal records</div>
          <div className="hk-wr-big"><CountUp value={c.count} from={0} /></div>
          <p className="hk-wr-say">{c.count === 1 ? "A new best, logged." : "New bests, logged. The heaviest:"}</p>
          <ul className="hk-wr-list">{c.top.map((t) => <li key={t.name}><b>{t.name}</b><span>{t.text}</span></li>)}</ul>
        </>
      );
    case "jump":
      return (
        <>
          <div className="hk-wr-eyebrow">Biggest jump</div>
          <div className="hk-wr-title">{c.name}</div>
          <div className="hk-wr-jump"><span className="a">{setText(c.then)}</span><span aria-hidden="true">→</span><span className="b">{setText(c.now)}</span></div>
          <p className="hk-wr-say">Your best set before the month, then your best in it.</p>
        </>
      );
    case "badges":
      return (
        <>
          <div className="hk-wr-eyebrow">Badges</div>
          <div className="hk-wr-big"><CountUp value={c.titles.length} from={0} /></div>
          <ul className="hk-wr-list">{c.titles.map((t) => <li key={t}><b>{t}</b></li>)}</ul>
        </>
      );
    case "checkins":
      return (
        <>
          <div className="hk-wr-eyebrow">Check-ins</div>
          <div className="hk-wr-big"><CountUp value={c.count} from={0} /></div>
          <p className="hk-wr-say">{c.count === 1 ? "Check-in sent to Rhys." : "Check-ins sent to Rhys."}</p>
        </>
      );
  }
}
