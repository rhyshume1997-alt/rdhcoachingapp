"use client";

import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { I } from "@/components/client/icons";
import { useToast } from "@/components/feedback/Toast";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { renderPrCard, shareImage, type ShareCardData } from "@/components/client/share-card";
import { tween } from "@/lib/motion/tokens";
import { nextText, nowText, setText, thenText, type NextTarget, type PlateTalk, type ThenNow } from "@/domain/engagement/hooks";
import { liftingLabCaption } from "@/domain/engagement/team-wins";
import { ShareToLiftingLab } from "@/components/live/ShareToLiftingLab";
import "./hooks.css";

/** "THU 10 DEC 2026" from an ISO date. */
export function cardDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(/,/g, "").toUpperCase();
}

const theme = (): "light" | "dark" => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/**
 * Share one PR as a story image. The first tap draws the card and shows it; the second shares it
 * (the share sheet needs a tap of its own on iPhone). Falls back to a download. In live mode the
 * sheet also offers "Share to Lifting Lab": the client's own tap, the lift and the set only.
 */
export function SharePr({ exercise, loadKg, reps, date, firstName, liftingLab = false }: { exercise: string; loadKg: number; reps: number; date: string; firstName?: string; liftingLab?: boolean }) {
  const [open, setOpen] = useState(false);
  // stable, so a parent re-rendering (the finish screen counting up) doesn't restart the drawing
  const data = useMemo<ShareCardData>(() => ({ title: exercise, date: cardDate(date), prs: [{ exercise, detail: setText({ loadKg, reps }) }], firstName }), [exercise, date, loadKg, reps, firstName]);
  return (
    <>
      <button type="button" className="hk-share-btn" onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-label={`Share your ${exercise} PR`}>
        <I.share size={16} /> Share
      </button>
      <AnimatePresence>
        {open && <PrSheet data={data} onClose={() => setOpen(false)}
          lab={liftingLab ? liftingLabCaption({ kind: "pr", title: exercise, big: setText({ loadKg, reps }), detail: "", date, text: "" }).trim() : null} />}
      </AnimatePresence>
    </>
  );
}

function PrSheet({ data, onClose, lab = null }: { data: ShareCardData; onClose: () => void; lab?: string | null }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useDismiss(true, onClose);
  useEffect(() => {
    let gone = false, made: string | null = null;
    renderPrCard(data, theme()).then((b) => { if (gone) return; made = URL.createObjectURL(b); setBlob(b); setUrl(made); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [data]);
  const go = async () => {
    if (!blob) return;
    emit("selection");
    const r = await shareImage(blob, `rdh-pr-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, `${data.title} PR`);
    if (r === "downloaded") toast({ title: "Saved the image", body: "It's in your downloads, ready for your story." });
    if (r !== "cancelled") onClose();
  };
  return (
    <motion.div className="hk-sheet-bg" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.sheet.in }} exit={{ opacity: 0, transition: tween.sheet.out }} onClick={onClose}>
      <motion.div className="hk-sheet" role="dialog" aria-modal="true" aria-label="Share your PR" onClick={(e) => e.stopPropagation()}
        style={{ transformOrigin: "bottom center" }} initial={{ y: "100%" }} animate={{ y: 0, transition: tween.sheet.in }} exit={{ y: "100%", transition: tween.sheet.out }}>
        <CloseX onClose={onClose} />
        <div className="hk-sheet-prev">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img src={url} alt={`${data.title} PR, ${data.prs?.[0]?.detail ?? ""}`} /> : <div className="hk-sheet-wait" aria-busy="true" />}
        </div>
        <p className="t-xs dim">Just the lift, the weight and the reps. Nothing about your body or food goes on it.</p>
        <div className="hk-sheet-acts">
          <button type="button" className="btn btn-line" onClick={onClose}>Not now</button>
          <button type="button" className="btn btn-accent" disabled={!blob} onClick={go}><I.share size={16} /> Share</button>
        </div>
        {lab && <div className="hk-sheet-lab"><ShareToLiftingLab blob={blob} caption={lab} fileName={`rdh-pr-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`} className="btn btn-line" /></div>}
      </motion.div>
    </motion.div>
  );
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
      <span><span className="t" style={{ display: "block" }}>Your {name}, wrapped</span><span className="s">Last month from your logs, one card at a time</span></span>
      <I.chevron />
    </a>
  );
}
