"use client";

import Link from "next/link";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { forwardRef, useEffect, useRef, useState, type ReactNode } from "react";
import { DrawnCheck, Ring, Stamp } from "@/components/motion/primitives";
import { BadgeStamp } from "@/components/brand/BadgeStamp";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { game, ui, curve } from "@/lib/motion/tokens";
import { levelName, levelOf, type Badge } from "@/domain/engagement/game";
import "./game.css";

/**
 * The game pieces: the level bar, points flying into it, the habit ring and badge stamps.
 * Every movement here is a response to something the client did. Nothing idles or loops, and with
 * reduced motion everything jumps straight to where it ends up.
 */

const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");

/** A number that counts up to its value whenever the value changes (never on its own). */
export function CountUp({ value, from, delay = 0, className, prefix = "" }: { value: number; from?: number; delay?: number; className?: string; prefix?: string }) {
  const { reduced } = useFeedback();
  const mv = useMotionValue(from ?? value);
  const [text, setText] = useState(prefix + fmt(from ?? value));
  useEffect(() => mv.on("change", (v) => setText(prefix + fmt(v))), [mv, prefix]);
  useEffect(() => {
    if (reduced) { mv.set(value); return; }
    const c = animate(mv, value, { ...game.count, delay });
    return () => c.stop();
  }, [value, reduced, mv, delay]);
  return <span className={`num ${className ?? ""}`} data-num>{text}</span>;
}

/**
 * The level bar. When points go up it fills with a satisfying ease; crossing into the next level
 * fills it to the end, then the level number pops and the bar starts again from the new level.
 */
export const LevelBar = forwardRef<HTMLDivElement, { points: number; href?: string; compact?: boolean; extra?: ReactNode; onLevelUp?: (level: number) => void }>(function LevelBar({ points, href, compact, extra, onLevelUp }, ref) {
  const { reduced } = useFeedback();
  const now = levelOf(points);
  const [shown, setShown] = useState(now.level);
  const [popKey, setPopKey] = useState(0);
  const mv = useMotionValue(now.progress);
  const scaleX = useTransform(mv, (v) => Math.max(0, Math.min(1, v)));
  const prev = useRef(points);
  const levelUp = useRef(onLevelUp);
  levelUp.current = onLevelUp;

  useEffect(() => {
    if (prev.current === points) return;
    const before = levelOf(prev.current), after = levelOf(points);
    prev.current = points;
    let c: ReturnType<typeof animate> | null = null;
    let live = true;
    if (reduced || after.level < before.level) {
      mv.set(after.progress);
      setShown(after.level);
      if (after.level > before.level) levelUp.current?.(after.level);
    } else if (after.level > before.level) {
      c = animate(mv, 1, game.fill);
      void c.finished.then(() => {
        if (!live) return;
        setShown(after.level);
        setPopKey((k) => k + 1);
        levelUp.current?.(after.level);
        mv.set(0);
        c = animate(mv, after.progress, game.fill);
      });
    } else {
      c = animate(mv, after.progress, game.fill);
    }
    return () => { live = false; c?.stop(); };
  }, [points, reduced, mv]);

  const lv = levelOf(points);
  const head = (
    <div className="gm-lv-head">
      <motion.span key={popKey} className="gm-lv-n" initial={popKey ? { scale: 1.4 } : false} animate={{ scale: 1 }} transition={game.pop}>
        Level <span className="num">{shown}</span>
      </motion.span>
      <span className="gm-lv-name">{levelName(shown)}</span>
      {extra}
      <span className="gm-lv-to num">{shown === lv.level ? `${fmt(lv.points - lv.from)} / ${fmt(lv.to - lv.from)}` : "Level up"}</span>
    </div>
  );
  const bar = (
    <div className="gm-lv-track" role="progressbar" aria-label={`Level ${lv.level}, ${lv.name}. ${fmt(lv.to - lv.points)} points to level ${lv.level + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lv.progress * 100)}>
      <motion.div className="gm-lv-fill" style={{ scaleX }} />
    </div>
  );
  return (
    <div ref={ref} className={`gm-lv${compact ? " compact" : ""}`}>
      {href ? <Link href={href} className="gm-lv-link">{head}{bar}</Link> : <>{head}{bar}</>}
    </div>
  );
});

export interface Flight { id: number; text: string; from: { x: number; y: number }; to: { x: number; y: number } }

/** "+2" travelling from where it was earned into the level bar. Never blocks a tap. */
export function PointsFlights({ flights, onLand }: { flights: Flight[]; onLand: (id: number) => void }) {
  const { reduced } = useFeedback();
  useEffect(() => {
    if (reduced) for (const f of flights) onLand(f.id);
  }, [reduced, flights, onLand]);
  if (reduced) return null;
  return (
    <div className="gm-flights" aria-hidden>
      {flights.map((f) => (
        <motion.span
          key={f.id}
          className="gm-fly num"
          initial={{ x: f.from.x, y: f.from.y, opacity: 0, scale: ui.enterScale }}
          animate={{ x: [f.from.x, f.from.x, f.to.x], y: [f.from.y, f.from.y - 28, f.to.y], opacity: [0, 1, 1, 0.4], scale: [ui.enterScale, 1.1, 0.95] }}
          transition={{ duration: game.fly.duration, ease: game.fly.ease, times: [0, 0.3, 1] }}
          onAnimationComplete={() => onLand(f.id)}
        >
          {f.text}
        </motion.span>
      ))}
    </div>
  );
}

/** Today's habits as a ring that closes as they're ticked. `closedKey` changes when a tap closes it. */
export function HabitRing({ done, total, closedKey }: { done: number; total: number; closedKey: number }) {
  const full = total > 0 && done >= total;
  return (
    <motion.div key={closedKey} className={`gm-ring${full ? " full" : ""}`} initial={closedKey ? { scale: ui.enterScale } : false} animate={{ scale: 1 }} transition={game.pop}>
      <Ring value={total ? done / total : 0} size={44} stroke={4}>
        {full ? <DrawnCheck done size={18} stroke={3} color="var(--accent-ink)" /> : <span className="num gm-ring-n">{done}/{total}</span>}
      </Ring>
    </motion.div>
  );
}

export const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * One badge, drawn as a stamp. Locked ones are a faint stamp with how to get them. A new one waits
 * as a note ("New badge · Tap to see it") until it's tapped: that tap presses the stamp down onto
 * the card (with its own sound and buzz), and it keeps a "New" tag until next time. Seen ones just
 * sit there, still. Reduced motion shows the stamp without the press.
 */
export function BadgeCard({ b, isNew, onSeen }: { b: Badge; isNew: boolean; onSeen?: (id: string) => void }) {
  const { emit } = useFeedback();
  const [down, setDown] = useState(isNew);
  // set only by the tap, so the press never plays on arriving at the page
  const [pressed, setPressed] = useState(false);
  useEffect(() => setDown(isNew), [isNew]);
  const earned = Boolean(b.earnedOn);
  const turn = () => {
    if (!down) return;
    emit("badge"); // inside the tap
    setDown(false);
    setPressed(true);
    onSeen?.(b.id);
  };
  if (!earned) {
    return (
      <li className="gm-badge locked" aria-label={`${b.title}, locked. ${b.how}`}>
        <BadgeStamp group={b.group} mark={b.mark} size={64} earned={false} />
        <span className="gm-b-t">{b.title}</span>
        <span className="gm-b-how">{b.how}</span>
        {b.need && b.need > 1 && <span className="gm-b-have num">{b.have ?? 0} of {b.need}</span>}
      </li>
    );
  }
  if (down) {
    return (
      <li className="gm-badge earned new">
        <button type="button" className="gm-note" onClick={turn} aria-label="New badge. Tap to see it">
          <span className="gm-new">New</span>
          <span className="gm-note-ring" aria-hidden="true" />
          <span className="gm-b-t">New badge</span>
          <span className="gm-b-on">Tap to see it</span>
        </button>
      </li>
    );
  }
  return (
    <li className={`gm-badge earned${isNew ? " new" : ""}`} aria-label={`${b.title}, earned ${shortDay(b.earnedOn!)}`}>
      {isNew && <span className="gm-new">New</span>}
      <Stamp play={pressed} className="gm-stamp"><BadgeStamp group={b.group} mark={b.mark} size={64} /></Stamp>
      <span className="gm-b-t">{b.title}</span>
      <span className="gm-b-on">{shortDay(b.earnedOn!)}</span>
    </li>
  );
}

/**
 * Badges the client has turned over on this phone. Seen state stays on the device. `seen` is what
 * was seen when the screen opened, so a badge turned over now keeps its "New" tag until next time.
 */
export function useSeenBadges(owner: string) {
  const key = `rdh:badges-seen:${owner}`;
  const [seen, setSeen] = useState<Set<string> | null>(null);
  useEffect(() => {
    try { setSeen(new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[])); } catch { setSeen(new Set()); }
  }, [key]);
  const mark = (id: string) => {
    try {
      const now = new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
      now.add(id);
      localStorage.setItem(key, JSON.stringify([...now]));
    } catch { /* private mode: it just shows again next time */ }
  };
  return { seen, mark };
}

/** Fades in at a beat of a sequence. A tap that skips sets `at` to 0. */
export function Beat({ at, children, className }: { at: number; children: ReactNode; className?: string }) {
  const { reduced } = useFeedback();
  return (
    <motion.div className={className} initial={reduced ? { opacity: 0 } : { opacity: 0, scale: ui.enterScale }} animate={{ opacity: 1, scale: 1 }} style={{ transformOrigin: "top center" }} transition={{ duration: reduced ? ui.micro : ui.popover, ease: curve.out, delay: reduced ? 0 : at }}>
      {children}
    </motion.div>
  );
}
