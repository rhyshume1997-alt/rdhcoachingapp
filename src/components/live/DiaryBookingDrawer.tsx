"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { ui, ease } from "@/lib/motion/tokens";
import { slotsForDay, type BookingSetup, type Now } from "@/domain/coaching/booking";
import "./availability.css";

const long = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export interface DiaryBookingDrawerProps {
  setup: BookingSetup;
  now: Now;
  bookingId: string | null;
  /** the last day the diary has bookings loaded for */
  lastDay: string;
  label: string;
  nameOf: (id?: string) => string;
  onClose: () => void;
  /** null when moved, else why not */
  onMove: (id: string, date: string, start: string) => Promise<string | null>;
  onCancel: (id: string) => Promise<void>;
}

/**
 * A booking in Rhys's diary: move it to another free time, or cancel it. The client's told
 * either way. Free times are the ones on Rhys's grid with nothing in them.
 */
export function DiaryBookingDrawer({ setup: s, now, bookingId, lastDay, label, nameOf, onClose, onMove, onCancel }: DiaryBookingDrawerProps) {
  const { emit } = useFeedback();
  const reduce = useReducedMotion();
  const b = s.bookings.find((x) => x.id === bookingId);
  const [date, setDate] = useState(b?.date ?? now.date);
  const [start, setStart] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!b) return;
    setDate(b.date); setStart(""); setSure(false); setError(null);
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const free = b ? slotsForDay({ ...s, bookings: s.bookings.filter((x) => x.id !== b.id) }, b.typeId, date, now, { coach: true }).filter((x) => x.state === "free") : [];
  const type = b ? s.types.find((t) => t.id === b.typeId) : undefined;
  const t = { duration: reduce ? 0 : ui.drawer, ease: ease.out };

  return (
    <AnimatePresence>
      {b && (
        <>
          <motion.div className="dbd-scrim" key="dbd-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: ui.drawer * ui.exitFactor } }} transition={t} onClick={onClose} />
          <motion.aside className="dbd" key="dbd" role="dialog" aria-modal="true" aria-label={`${nameOf(b.clientId)}'s booking`}
            initial={{ opacity: 0, x: reduce ? 0 : 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: reduce ? 0 : 16, transition: { duration: ui.drawer * ui.exitFactor, ease: ease.out } }} transition={t}>
            <div className="dbd-h">
              <div>
                <div className="label">Booking</div>
                <h2 className="d-s" style={{ margin: "4px 0 0" }}>{nameOf(b.clientId)}</h2>
                <p className="t-s muted" style={{ margin: "2px 0 0" }}>{type?.name ?? "Session"} · {long(b.date)}, {b.start}</p>
              </div>
              <button ref={closeRef} className="cs-link" onClick={onClose}>Close</button>
            </div>

            <section className="dbd-sec" aria-label="Move it">
              <div className="label">Move it to</div>
              <div className="dbd-row">
                <label className="cs-field"><span>Day</span><input type="date" value={date} min={now.date} max={lastDay} onChange={(e) => { setDate(e.target.value); setStart(""); setError(null); }} aria-label="Move to day" /></label>
                <label className="cs-field"><span>Time</span>
                  <select value={start} onChange={(e) => { setStart(e.target.value); setError(null); }} aria-label="Move to time" disabled={!free.length}>
                    <option value="">{free.length ? "Pick a time" : "Nothing free"}</option>
                    {free.map((x) => <option key={x.start} value={x.start}>{x.start}–{x.end}</option>)}
                  </select>
                </label>
              </div>
              {error && <p className="lv-msg err" role="alert">{error}</p>}
              <div className="lv-acts" style={{ marginTop: 10 }}>
                <button className="btn btn-accent" disabled={!start || busy} onClick={async () => {
                  emit("confirm");
                  setBusy(true);
                  const err = await onMove(b.id, date, start).catch(() => "Check your signal and try again.").finally(() => setBusy(false));
                  if (err) setError(err);
                }}>{busy ? "Moving…" : "Move it"}</button>
              </div>
              <p className="t-xs dim" style={{ margin: "8px 0 0" }}>{nameOf(b.clientId).split(" ")[0]} gets a note with the new time.</p>
            </section>

            <section className="dbd-sec" aria-label="Cancel it">
              <div className="label">Or cancel it</div>
              {sure
                ? <button className="btn btn-line" disabled={busy} onClick={async () => { emit("confirm"); setBusy(true); try { await onCancel(b.id); } catch { setError("That didn't go. Check your signal and try again."); } finally { setBusy(false); } }}>Yes, cancel {label ? "it" : "this booking"}</button>
                : <button className="cs-link" onClick={() => { emit("selection"); setSure(true); }}>Cancel this booking</button>}
              <p className="t-xs dim" style={{ margin: "8px 0 0" }}>They&apos;ll see it&apos;s cancelled in the app.</p>
            </section>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
