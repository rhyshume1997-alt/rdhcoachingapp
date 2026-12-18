"use client";

import { Achievement } from "../Achievement";
import { I } from "@/components/client/icons";
import { nextText, nowText, setText, thenText, type NextTarget, type PlateTalk, type ThenNow } from "@/domain/engagement/hooks";
import { liftingLabCaption } from "@/domain/engagement/team-wins";

import "./hooks.css";

/** "THU 10 DEC 2026" from an ISO date. */
export function cardDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(/,/g, "").toUpperCase();
}

export function SharePr({ exercise, loadKg, reps, date, liftingLab = false }: { exercise: string; loadKg: number; reps: number; date: string; firstName?: string; liftingLab?: boolean }) {
  const numbers = setText({loadKg,reps});
  return <Achievement pr story={{ label:"Personal record", title:exercise, date:cardDate(date), numbers }}
    lab={liftingLab ? liftingLabCaption({ kind:"pr", title:exercise, big:numbers, detail:"", date, text:"" }).trim() : undefined} />;
}

/** The finish screen's last word: what to aim for next time, from Rhys's programme. */
export function NextTime({ targets }: { targets: NextTarget[] }) {
  if (!targets.length) return null;
  return (
    <section className="hk-next" aria-label="Next time">
      <div className="label">Next time</div>
      {targets.map((t) => <p key={t.exerciseId} className="hk-next-line">{nextText(t)}</p>)}
      <p className="t-xs dim">From Rhys&apos;s rep range for it. It&apos;ll be ready in the workout.</p>
    </section>
  );
}

/** "3 months ago: Squat 80kg × 5. Today: 100kg × 5." */
export function ThenNowList({ items, when = "Today", label = "Then and now" }: { items: ThenNow[]; when?: string; label?: string }) {
  if (!items.length) return null;
  return (
    <section className="hk-tn" aria-label={label}>
      <div className="label">{label}</div>
      <ul>
        {items.map((x) => (
          <li key={x.exerciseId}>
            <span className="hk-tn-then">{thenText(x)}</span>
            <span className="hk-tn-now">{nowText(x, when)}</span>
            <Achievement story={{label:"Then and now",title:x.name,date:cardDate(x.now.date),
              detail:"A stronger set",numbers:`${setText(x.then)} to ${setText(x.now)}`}} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "That's a 20kg plate each side on Squat since you started." */
export function PlateTalkList({ items }: { items: PlateTalk[] }) {
  if (!items.length) return null;
  return (
    <section className="hk-plates" aria-label="In plates">
      <div className="label">In plates</div>
      <ul>
        {items.map((p) => (
          <li key={p.exerciseId}>
            <span className="hk-plate-mark" aria-hidden="true" />
            <span><strong>{p.text}</strong> <span className="dim">{setText(p.then)} then, {setText(p.now)} now.</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The way into last month's Wrapped. */
export function WrappedLink({ name, href = "/app/wrapped" }: { name: string; href?: string }) {
  return (
    <a href={href} className="hk-wrap-link" aria-label={`Your ${name}, wrapped`}>
      <span className="m">{name.slice(0, 3).toUpperCase()}</span>
      <span><span className="t" style={{ display: "block" }}>Your {name}, wrapped</span><span className="s">Look back at your month</span></span>
      <I.chevron />
    </a>
  );
}
