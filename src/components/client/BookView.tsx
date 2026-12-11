"use client";

import { Empty, PageHeader, backTo } from "@/components/client/ui/Ui";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import "./book.css";
import "./reminders.css";
import "./onboarding.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { tween, ui } from "@/lib/motion/tokens";
import { addDays, canCancel, dayLabel, endOf, icsFor, slotsForDay, type Booking, type BookingSetup, type Now, type SessionType, type Slot } from "@/domain/coaching/booking";

const DAYS = 14;
const fmtDay = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const STATE_TEXT: Record<Slot["state"], string> = { free: "Free", yours: "Yours", taken: "Taken", blocked: "Not available", too_soon: "Too soon", past: "" };

export interface BookViewProps {
  /** types already narrowed to the ones this client can book */
  setup: BookingSetup;
  me: string;
  now: Now;
  hydrated: boolean;
  coachName: string;
  /** null when booked, else why not */
  onBook: (type: SessionType, day: string, start: string) => Promise<string | null>;
  onCancel: (b: Booking, type: SessionType) => Promise<string | null>;
  live?: boolean;
  protoBar?: ReactNode;
  /** a wa.me link for moving a booking that's too close to cancel; plain words without it */
  whatsapp?: string | null;
}

/** Booking a session with Rhys. Taken times never say who has them. */
export function BookView({ setup: s, me, now, hydrated, coachName, onBook, onCancel, live = false, protoBar, whatsapp = null }: BookViewProps) {
  const { emit } = useFeedback();
  const toast = useToast();
  const types = s.types.filter((t) => t.on);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const days = Array.from({ length: DAYS }, (_, i) => addDays(now.date, i));
  const firstFree = days.find((d) => type && dayLabel(slotsForDay(s, type.id, d, now, { clientId: me })).free > 0) ?? days[0]!;
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? firstFree;
  const [slot, setSlot] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // the confirm sits below the times: bring it into view (above the tab bar) when it opens
  const showConfirm = useCallback((el: HTMLDivElement | null) => { el?.scrollIntoView({ block: "nearest" }); }, []);
  const tab = live ? "today" : "coach";
  if (!hydrated) return <ClientShell active={tab} live={live} wide><div style={{ minHeight: 600 }} /></ClientShell>;
  if (!type) {
    return (
      <ClientShell active={tab} live={live} wide>
        {protoBar}
        <PageHeader back={backTo(live ? "today" : "coach", !!live)} eyebrow="Book a session" title={`Book with ${coachName}`} />
        <section className="section"><Empty>{coachName} hasn&apos;t opened any sessions for booking yet. When there are times to book, they&apos;ll show here.</Empty></section>
      </ClientShell>
    );
  }

  const all = slotsForDay(s, type.id, day, now, { clientId: me }).filter((x) => x.state !== "past");
  // times inside the notice period are folded into one line, not a row of greyed-out buttons
  const soon = all.filter((x) => x.state === "too_soon");
  const slots = all.filter((x) => x.state !== "too_soon");
  const mine = s.bookings.filter((b) => b.clientId === me && b.status === "booked" && b.date >= now.date).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  const doBook = async () => {
    if (!slot || busy) return;
    emit("confirm"); // in the tap, before anything waits
    setBusy(true);
    const err = await onBook(type, day, slot).catch(() => "Check your signal and try again.").finally(() => setBusy(false));
    if (err) { setError(err); return; }
    setSlot(null); setError(null);
    toast({ title: `Booked: ${fmtDay(day)}, ${slot}`, body: `${coachName} has it. Add it to your calendar from Your bookings.` });
  };

  return (
    <ClientShell active={tab} live={live} wide>
      {protoBar}
      <PageHeader back={backTo(live ? "today" : "coach", !!live)} eyebrow="Book a session" title={`Book with ${coachName}`} lede="Pick a day, then a time." />

      {mine.length > 0 && (
      <section className="section bk-mine" aria-label="Your bookings">
        <div className="sec-head"><span className="label">Your bookings</span></div>
        {(
          <ul className="rm-list">
            {mine.map((b) => {
              const t = s.types.find((x) => x.id === b.typeId)!;
              const ics = `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(b, t, coachName))}`;
              const ok = canCancel(s, b, now);
              return (
                <li key={b.id}>
                  <div className="rm-t">{t.name}</div>
                  <div className="rm-b">{fmtDay(b.date, { weekday: "long", day: "numeric", month: "long" })}, {b.start}–{endOf(b)} · {t.where}</div>
                  <div className="bk-acts">
                    <a className="btn btn-line" href={ics} download={`rdh-${b.date}-${b.start.replace(":", "")}.ics`}>Add to calendar</a>
                    {ok ? (
                      confirmCancel === b.id ? (
                        <Pressable className="btn btn-line" feedback="confirm" onClick={async () => {
                          const err = await onCancel(b, t);
                          setConfirmCancel(null);
                          if (err) { setError(err); return; }
                          toast({ title: "Cancelled", body: "The slot's free for someone else now." });
                        }}>Yes, cancel it</Pressable>
                      ) : <button className="st-later" onClick={() => setConfirmCancel(b.id)}>Cancel</button>
                    ) : whatsapp ? (
                      <span className="t-xs dim">Under {t.cancelHours} hours to go. <a className="bk-wa" href={whatsapp} target="_blank" rel="noopener noreferrer">Message {coachName} on WhatsApp</a> to move it.</span>
                    ) : <span className="t-xs dim">Under {t.cancelHours} hours to go. Message {coachName} to move it.</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {types.length > 1 && (
        <section className="section">
          <div className="seg bk-types" role="radiogroup" aria-label="Session type">
            {types.map((t) => (
              <button key={t.id} role="radio" aria-checked={t.id === type.id} onClick={() => { emit("selection"); setTypeId(t.id); setSlot(null); setPicked(null); }}>
                {t.name} · {t.minutes} min
              </button>
            ))}
          </div>
          <div className="t-xs dim" style={{ marginTop: 8 }}>{type.where} · up to {type.perWeek} a week · book {type.noticeHours}+ hours ahead</div>
        </section>
      )}

      <section className="section" aria-label="Days">
        <div className="bk-days" role="listbox" aria-label="Pick a day">
          {days.map((d) => {
            const l = dayLabel(slotsForDay(s, type.id, d, now, { clientId: me }));
            return (
              <button key={d} role="option" aria-selected={d === day} className={`bk-day${l.free ? "" : " none"}`} onClick={() => { emit("selection"); setPicked(d); setSlot(null); setError(null); }}>
                <span className="bk-dw">{d === now.date ? "Today" : fmtDay(d, { weekday: "short" })}</span>
                <span className="bk-dn num">{fmtDay(d, { day: "numeric" })}</span>
                <span className="bk-dl">{l.text}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="section" aria-label={`Times on ${fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}`}>
        <div className="sec-head"><span className="label">{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}</span></div>
        {soon.length > 0 && (
          <p className="bk-soon t-xs dim">{soon.length === 1 ? `${soon[0]!.start} is` : `${soon[0]!.start} to ${soon[soon.length - 1]!.start} are`} too soon to book. Book at least {type.noticeHours} hours ahead{whatsapp ? <>, or <a className="bk-wa" href={whatsapp} target="_blank" rel="noopener noreferrer">message {coachName}</a></> : ""}.</p>
        )}
        {slots.length === 0 ? (soon.length === 0 ? <Empty>{coachName} isn&apos;t booking sessions this day. Pick another day above.</Empty> : null) : (
          <div className="bk-slots">
            {slots.map((x) => (
              <button
                key={x.start}
                className={`bk-slot ${x.state}`}
                disabled={x.state !== "free"}
                aria-pressed={slot === x.start}
                aria-label={`${x.start} to ${x.end}, ${STATE_TEXT[x.state]}`}
                onClick={() => { emit("selection"); setSlot(x.start); setError(null); }}
              >
                <span className="num">{x.start}</span>
                <span className="bk-st">{STATE_TEXT[x.state]}</span>
              </button>
            ))}
          </div>
        )}
        <AnimatePresence>
          {slot && (
            <motion.div className="bk-confirm" ref={showConfirm} style={{ transformOrigin: "top center" }} initial={{ opacity: 0, scale: ui.enterScale }} animate={{ opacity: 1, scale: 1, transition: tween.popover.in }} exit={{ opacity: 0, scale: ui.enterScale, transition: tween.popover.out }}>
              <div className="rm-ol">{type.name}</div>
              <div className="t-s muted">{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}, {slot}–{slots.find((x) => x.start === slot)?.end} · {type.where}</div>
              {error && <p className="bk-err" role="alert">{error}</p>}
              <div className="st-go">
                <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={() => void doBook()} disabled={busy}>{busy ? "Booking…" : "Book it"}</Pressable>
                <button className="st-later" onClick={() => setSlot(null)}>Not this one</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="sec-gap" />
    </ClientShell>
  );
}
