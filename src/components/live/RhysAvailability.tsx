"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { fmtDate } from "@/lib/dates";
import { addTimeOffAction, newCalendarFeedAction, removeTimeOffAction, stopCalendarFeedAction } from "@/server/actions/calendar";
import type { TimeOff } from "@/server/live/calendar";
import "./availability.css";

/**
 * Rhys's time off: a holiday over several days, a day, or part of one. Clients see it as busy,
 * never the note. It never cancels a booking: anything already booked then is pointed out so Rhys
 * can move or cancel it himself from the diary.
 */
export function TimeOffBox({ items, today }: { items: TimeOff[]; today: string }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState("");
  const [part, setPart] = useState(false);
  const [fromTime, setFromTime] = useState("12:00");
  const [toTime, setToTime] = useState("14:00");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const when = (t: TimeOff) => t.fromTime
    ? `${fmtDate(t.from, "day")}, ${t.fromTime}–${t.toTime === "23:59" ? "24:00" : t.toTime}`
    : t.until !== t.from ? `${fmtDate(t.from, "day")} to ${fmtDate(t.until, "day")}` : `${fmtDate(t.from, "day")}, all day`;

  return (
    <section className="au-box av-box" aria-label="Time off">
      <div className="label">Time off</div>
      <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>Holidays and days you&apos;re not in. Clients just see busy, never the note. Anything already booked stays booked.</p>
      {items.length > 0 && (
        <ul className="av-list">
          {items.map((t) => (
            <li key={t.id}>
              <span><b className="num">{when(t)}</b>{t.note ? <span className="t-xs dim"> · {t.note}</span> : null}</span>
              <button className="cs-link" disabled={pending} aria-label={`Remove time off: ${when(t)}`} onClick={() => start(async () => { emit("selection"); await removeTimeOffAction(t.id); router.refresh(); })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="av-form">
        <label className="cs-field"><span>From</span><input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} aria-label="Time off from" /></label>
        {!part && <label className="cs-field"><span>To (optional)</span><input type="date" value={until} min={from} onChange={(e) => setUntil(e.target.value)} aria-label="Time off to" /></label>}
        {part && <label className="cs-field"><span>From time</span><input type="time" value={fromTime} step={900} onChange={(e) => setFromTime(e.target.value)} aria-label="Time off from time" /></label>}
        {part && <label className="cs-field"><span>To time</span><input type="time" value={toTime} step={900} onChange={(e) => setToTime(e.target.value)} aria-label="Time off to time" /></label>}
        <label className="cs-field wide"><span>Note, just for you</span><input value={note} maxLength={80} placeholder="Like 'Lanzarote'" onChange={(e) => setNote(e.target.value)} aria-label="Time off note" /></label>
        <label className="au-email wide"><input type="checkbox" checked={part} onChange={(e) => { setPart(e.target.checked); setUntil(""); }} /><span>Part of a day</span></label>
      </div>
      <div className="lv-acts" style={{ marginTop: 10, alignItems: "center" }}>
        <button className="btn btn-accent" disabled={pending || !from} onClick={() => start(async () => {
          const r = await addTimeOffAction({ from, until: part ? null : until || null, fromTime: part ? fromTime : null, toTime: part ? toTime : null, note });
          if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
          emit("confirm");
          setMsg({ ok: r.clashes ? `Saved. ${r.clashes === 1 ? "1 booking is" : `${r.clashes} bookings are`} already in that time. Move or cancel ${r.clashes === 1 ? "it" : "them"} from the diary.` : "Saved. Clients see it as busy now." });
          setNote(""); setUntil("");
          router.refresh();
        })}>{pending ? "Saving…" : "Add time off"}</button>
        {msg.ok && <span className="lv-msg ok" role="status">{msg.ok}</span>}
        {msg.error && <span className="lv-msg err" role="alert">{msg.error}</span>}
      </div>
    </section>
  );
}

/**
 * A private link for Rhys's phone calendar. Only its fingerprint is kept, so the link shows once,
 * when it's made. A new one stops the old one working.
 */
export function CalendarFeedBox({ madeAt }: { madeAt: string | null }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sure, setSure] = useState(false);

  const make = () => start(async () => {
    const r = await newCalendarFeedAction();
    if (!r.ok) { emit("warning"); return; }
    emit("confirm");
    setUrl(r.url); setSure(false); setCopied(false);
    router.refresh();
  });

  return (
    <section className="au-box av-box" aria-label="Calendar feed">
      <div className="label">In your phone&apos;s calendar</div>
      <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>A private link your phone&apos;s calendar can subscribe to. It shows bookings with first names and the session, nothing else. Keep it to yourself.</p>
      {url ? (
        <div className="av-feed">
          <input readOnly value={url} aria-label="Your calendar link" onFocus={(e) => e.currentTarget.select()} />
          <div className="lv-acts" style={{ alignItems: "center" }}>
            <button className="btn btn-line" onClick={async () => { emit("selection"); try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy link"}</button>
            <a className="btn btn-line" href={url.replace(/^https?:/, "webcal:")}>Open in calendar</a>
          </div>
          <p className="t-xs dim" style={{ margin: "8px 0 0" }}>This is the only time it&apos;s shown. Lose it and you can make a new one.</p>
        </div>
      ) : madeAt ? (
        <p className="t-s" style={{ margin: "0 0 10px" }}>You made a link on {fmtDate(madeAt, "year")}. It&apos;s working.</p>
      ) : null}
      <div className="lv-acts" style={{ marginTop: 10, alignItems: "center" }}>
        {!madeAt && !url && <button className="btn btn-accent" disabled={pending} onClick={make}>{pending ? "Making…" : "Make a calendar link"}</button>}
        {(madeAt || url) && (sure
          ? <button className="btn btn-line" disabled={pending} onClick={make}>Yes, make a new one</button>
          : <button className="cs-link" onClick={() => setSure(true)}>Make a new link (the old one stops working)</button>)}
        {(madeAt || url) && <button className="cs-link" disabled={pending} onClick={() => start(async () => { emit("selection"); await stopCalendarFeedAction(); setUrl(null); router.refresh(); })}>Turn it off</button>}
      </div>
    </section>
  );
}
