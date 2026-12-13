"use client";

import { backTo } from "@/components/client/ui/Ui";
import { BackLink } from "@/components/ui/BackLink";
import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRef, useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import "./book.css";
import "./reminders.css";
import "./onboarding.css";
import "./calendar.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { Drawing } from "@/components/brand/Drawing";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease, ui } from "@/lib/motion/tokens";
import { addDays, canCancel, endOf, icsFor, type Booking, type BookingSetup, type Now, type SessionType } from "@/domain/coaching/booking";
import { calendarWeek, canMove, moveWindowHours, type CalCell, type CalDay } from "@/domain/coaching/calendar";

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const long = (iso: string) => fmt(iso, { weekday: "long", day: "numeric", month: "long" });
const short = (iso: string) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });
const CELL_TEXT: Record<CalCell["state"], string> = { free: "Free", yours: "Yours", busy: "Busy", too_soon: "Too soon", past: "Gone" };

export interface BookCalendarProps {
  /** types already narrowed to the ones this client can book */
  setup: BookingSetup;
  me: string;
  now: Now;
  /** Monday of this week */
  monday: string;
  /** weeks they can look ahead, this one included */
  weeks: number;
  /** the client's own training days, 1 = Monday */
  trainingDays: number[];
  coachName: string;
  /** null when it worked, else why not */
  onBook: (type: SessionType, day: string, start: string) => Promise<string | null>;
  onMove: (b: Booking, day: string, start: string) => Promise<string | null>;
  onCancel: (b: Booking, type: SessionType) => Promise<string | null>;
  live?: boolean;
  protoBar?: ReactNode;
  /** a wa.me link to message Rhys about a late change, only if Rhys has switched it on */
  whatsapp?: string | null;
}

/**
 * The client's calendar in Book: Rhys's week, a week at a time, swipe for the next. Free times
 * can be booked; everyone else's time is "Busy", never whose or why; their own training days have
 * a light marker. Moving a booking is one step: pick it, pick a free time, done.
 */
export function BookCalendarView({ setup: s, me, now, monday, weeks, trainingDays, coachName, onBook, onMove, onCancel, live = true, protoBar, whatsapp = null }: BookCalendarProps) {
  const { emit } = useFeedback();
  const toast = useToast();
  const reduce = useReducedMotion();
  const types = s.types.filter((t) => t.on);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [week, setWeek] = useState(0);
  const [dir, setDir] = useState(0);
  const [picked, setPicked] = useState<{ date: string; start: string } | null>(null);
  // the day open under the day strip; null means "the first one with something free"
  const [dayPick, setDayPick] = useState<string | null>(null);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sub = useSubmitState();
  const busy = sub.busy;
  // after a booking or move the panel stays green for a moment, then goes. Tapping something
  // else in that moment (Move, another time) wins: the timer mustn't wipe what they just chose.
  const settle = useRef<number | undefined>(undefined);
  const stopSettle = () => { window.clearTimeout(settle.current); settle.current = undefined; };

  const type = (moving ? types.find((t) => t.id === moving.typeId) : null) ?? types.find((t) => t.id === typeId) ?? types[0];
  const tab = "more";
  if (!type) {
    return (
      <ClientShell active={tab} live={live} wide>
        {protoBar}
        <section className="section"><div className="label accent">Book a session</div><h1 className="d-xl" style={{ margin: "8px 0 0" }}>Book with {coachName}</h1></section>
        <section className="section"><div className="fr-empty-drawn"><Drawing name="calendar" size={96} /><p className="fr-empty">{coachName} hasn&apos;t opened any sessions for booking yet.</p></div></section>
      </ClientShell>
    );
  }

  const wk = calendarWeek(s, type.id, addDays(monday, 7 * week), now, me, trainingDays);
  const mine = s.bookings.filter((b) => b.clientId === me && b.status === "booked" && b.date >= now.date).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const freeOn = (d: CalDay) => d.cells.filter((c) => c.state === "free").length;
  const openDay = wk.days.find((d) => d.date === dayPick) ?? wk.days.find((d) => freeOn(d) > 0) ?? wk.days.find((d) => d.date >= now.date) ?? wk.days[0]!;
  const pickedCell = picked ? wk.days.find((d) => d.date === picked.date)?.cells.find((c) => c.start === picked.start) : undefined;
  const weekLabel = week === 0 ? "This week" : week === 1 ? "Next week" : `${fmt(wk.monday, { day: "numeric", month: "short" })} to ${fmt(addDays(wk.monday, 6), { day: "numeric", month: "short" })}`;

  const go = (step: number) => {
    const next = Math.max(0, Math.min(weeks - 1, week + step));
    if (next === week) return;
    emit("selection");
    setDir(step); setWeek(next); setPicked(null); setError(null); setDayPick(null);
  };

  const confirm = async () => {
    if (!picked || busy) return;
    setError(null);
    const err = await sub.run(async () => {
      const e = moving ? await onMove(moving, picked.date, picked.start) : await onBook(type, picked.date, picked.start);
      return e ? { ok: false, error: e } : { ok: true };
    }).catch(() => ({ ok: false, error: "That didn't go. Check your signal and try again." }));
    if (!err) return;
    if (!err.ok) { setError(err.error ?? null); return; }
    toast(moving
      ? { title: `Moved to ${short(picked.date)}, ${picked.start}`, body: `${coachName} knows. The old time's free again.` }
      : { title: `Booked: ${short(picked.date)}, ${picked.start}`, body: `${coachName} has it. Add it to your calendar below.` });
    // green for a moment, then the panel goes
    stopSettle();
    settle.current = window.setTimeout(() => { settle.current = undefined; setPicked(null); setMoving(null); setError(null); }, submitTok.seeMs);
  };

  /** Undo a cancel: book the same time again, through the same rules (notice, weekly limit, overlaps). */
  const rebook = async (b: Booking, t: (typeof s.types)[number]) => {
    const err = await onBook(t, b.date, b.start).catch(() => "That didn't go. Check your signal and try again.");
    toast(err
      ? { title: "Couldn't book it again", body: /taken|booked|overlap|free/i.test(err) ? "Someone's taken that time since. Pick another." : err, tone: "problem" }
      : { title: `Booked again: ${short(b.date)}, ${b.start}`, body: `${coachName} has it.` });
  };

  const startMove = (b: Booking) => {
    emit("selection");
    stopSettle();
    setMoving(b); setTypeId(b.typeId); setPicked(null); setError(null); setConfirmCancel(null);
    // jump to the week the booking is in, so the next free times are right there
    const w = Math.max(0, Math.min(weeks - 1, Math.floor((Date.parse(`${b.date}T12:00:00Z`) - Date.parse(`${monday}T12:00:00Z`)) / (7 * 86_400_000))));
    setDir(w - week); setWeek(w); setDayPick(b.date);
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <ClientShell active={tab} live={live} wide>
      {protoBar}
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 10 }}>
        <BackLink {...backTo(tab, !!live)} />
        <div className="label accent">Book a session</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Book with {coachName}</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Pick a day, then a time. Busy times never say who.</p>
      </section>

      {types.length > 1 && !moving && (
        <section className="section" style={{ paddingTop: 4 }}>
          <div className="seg bk-types" role="radiogroup" aria-label="Session type">
            {types.map((t) => (
              <button key={t.id} role="radio" aria-checked={t.id === type.id} onClick={() => { emit("selection"); setTypeId(t.id); setPicked(null); }}>
                {t.name} · {t.minutes} min
              </button>
            ))}
          </div>
        </section>
      )}

      {moving && (
        <section className="section" style={{ paddingTop: 4 }}>
          <div className="cal-moving" role="status">
            <span>Moving your {type.name.toLowerCase()} on <b>{short(moving.date)}, {moving.start}</b>. Pick a new time.</span>
            <button className="st-later" onClick={() => { emit("selection"); setMoving(null); setPicked(null); setError(null); }}>Keep it</button>
          </div>
        </section>
      )}

      <section className="section" aria-label="Rhys's week" style={{ paddingTop: 4 }}>
        <div className="cal-nav">
          <button className="cal-arrow" aria-label="Week before" disabled={week === 0} onClick={() => go(-1)}>‹</button>
          <div className="cal-wk">
            <b>{weekLabel}</b>
            <span className="t-xs dim num">{fmt(wk.monday, { day: "numeric", month: "short" })} – {fmt(addDays(wk.monday, 6), { day: "numeric", month: "short" })} · {wk.free} free</span>
          </div>
          <button className="cal-arrow" aria-label="Week after" disabled={week >= weeks - 1} onClick={() => go(1)}>›</button>
        </div>
        <motion.div
          key={week}
          initial={{ opacity: 0, x: reduce || !dir ? 0 : Math.sign(dir) * 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: duration.fast, ease: ease.out }}
        >
          <div className="bd-days" role="tablist" aria-label={`Days, ${long(wk.monday)} to ${long(addDays(wk.monday, 6))}`}>
            {wk.days.map((d) => {
              const n = freeOn(d);
              const gone = d.date < now.date;
              return (
                <button key={d.date} type="button" role="tab" aria-selected={d.date === openDay.date} disabled={gone}
                  className={`bd-day${d.date === now.date ? " today" : ""}${n === 0 ? " none" : ""}`}
                  aria-label={`${long(d.date)}, ${d.away ? `${coachName}'s away` : n === 0 ? "nothing free" : `${n} free`}${d.training ? ", your training day" : ""}`}
                  onClick={() => { emit("selection"); setDayPick(d.date); setPicked(null); setError(null); }}>
                  <span className="bd-dw">{fmt(d.date, { weekday: "short" }).slice(0, 3)}</span>
                  <span className="bd-dn num">{fmt(d.date, { day: "numeric" })}</span>
                  <span className="bd-df">{d.away ? "Away" : n ? `${n} free` : "–"}</span>
                  {d.training && <i className="bd-dot" aria-hidden />}
                </button>
              );
            })}
          </div>

          <div className="bd-dayhead" role="tabpanel" aria-label={long(openDay.date)}>
            <h2 className="bd-dayt">{long(openDay.date)}</h2>
            {openDay.training && <span className="bd-train"><i className="bd-dot" aria-hidden /> Your training day</span>}
          </div>
          {wk.times.length === 0 ? <p className="fr-empty">{coachName} isn&apos;t booking sessions this week.</p>
            : openDay.away ? <p className="fr-empty">{coachName}&apos;s away this day.</p>
            : openDay.cells.length === 0 ? <p className="fr-empty">{coachName}&apos;s not in this day. Pick another.</p>
            : (
            <div className="bd-slots" role="group" aria-label={`Times on ${long(openDay.date)}`}>
              {openDay.cells.filter((c) => c.state !== "past").map((c) => {
                const isMoving = !!moving && c.bookingId === moving.id;
                const label = `${long(openDay.date)} ${c.start} to ${c.end}, ${isMoving ? "Moving" : CELL_TEXT[c.state]}`;
                if (c.state === "free") {
                  const sel = picked?.date === openDay.date && picked.start === c.start;
                  return (
                    <button key={c.start} type="button" className={`bd-slot free${sel ? " sel" : ""}`} aria-label={label} aria-pressed={sel}
                      onClick={() => { emit("selection"); stopSettle(); setPicked({ date: openDay.date, start: c.start }); setError(null); }}>
                      <b className="num">{c.start}</b>
                    </button>
                  );
                }
                return (
                  <div key={c.start} role="img" aria-label={label} className={`bd-slot ${c.state}${isMoving ? " moving" : ""}`}>
                    <b className="num">{c.start}</b><span>{isMoving ? "Moving" : c.state === "yours" ? "Yours" : c.state === "busy" ? "Busy" : "Too soon"}</span>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
        {wk.times.length > 0 && wk.free === 0 && <p className="t-xs dim" style={{ margin: "10px 0 0" }}>Nothing free this week.{week < weeks - 1 ? " Try the next week with the arrow." : ""}</p>}

        <AnimatePresence>
          {picked && pickedCell && (
            <motion.div className="bk-confirm" key="confirm" role="group" aria-label={moving ? "Move it" : "Book it"}
              initial={{ opacity: 0, y: reduce ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: duration.fast * ui.exitFactor } }}
              transition={{ duration: duration.base, ease: ease.out }}>
              <div className="rm-ol">{type.name}{moving ? `: move from ${short(moving.date)}, ${moving.start}` : ""}</div>
              <div className="t-s muted">{long(picked.date)}, {picked.start}–{pickedCell.end}{type.where ? ` · ${type.where}` : ""}</div>
              {error && <p className="bk-err" role="alert">{error}</p>}
              <div className="st-go">
                <SubmitButton type="button" phase={sub.phase} className="btn btn-accent btn-lg" onClick={() => void confirm()} busyLabel={moving ? "Moving…" : "Booking…"} doneLabel={moving ? "Moved" : "Booked"}>
                  {moving ? "Move it" : "Book it"}
                </SubmitButton>
                <button className="st-later" onClick={() => { setPicked(null); setError(null); }}>Not this one</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Your bookings">
        <div className="sec-head"><span className="label">Your bookings</span></div>
        {mine.length === 0 ? <div className="fr-empty-drawn"><Drawing name="calendar" size={80} /><p className="fr-empty">Nothing booked yet.</p></div> : (
          <ul className="rm-list">
            {mine.map((b) => {
              const t = s.types.find((x) => x.id === b.typeId);
              if (!t) return null;
              const ics = `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(b, t, coachName))}`;
              const okCancel = canCancel(s, b, now);
              const okMove = canMove(s, b, now);
              return (
                <li key={b.id} className={moving?.id === b.id ? "cal-li-moving" : undefined}>
                  <div className="rm-t">{t.name}</div>
                  <div className="rm-b">{long(b.date)}, {b.start}–{endOf(b)}{t.where ? ` · ${t.where}` : ""}</div>
                  <div className="bk-acts">
                    <a className="btn btn-line" href={ics} download={`rdh-${b.date}-${b.start.replace(":", "")}.ics`}>Add to calendar</a>
                    {okMove && moving?.id !== b.id && <button className="btn btn-line" onClick={() => startMove(b)} aria-label={`Move ${t.name} on ${long(b.date)}, ${b.start}`}>Move</button>}
                    {okCancel && (confirmCancel === b.id ? (
                      <Pressable className="btn btn-line" feedback="confirm" onClick={async () => {
                        const err = await onCancel(b, t);
                        setConfirmCancel(null);
                        if (err) { setError(err); return; }
                        if (moving?.id === b.id) setMoving(null);
                        toast({ title: "Cancelled", body: "The slot's free for someone else now.", action: { label: "Undo", onClick: () => { emit("confirm"); void rebook(b, t); } } });
                      }}>Yes, cancel it</Pressable>
                    ) : <button className="st-later" onClick={() => { emit("selection"); setConfirmCancel(b.id); }}>Cancel</button>)}
                    {!okMove && !okCancel && <span className="t-xs dim">Under {Math.max(moveWindowHours(s, b), t.cancelHours)} hours to go. {whatsapp ? <a className="bk-wa" href={whatsapp} target="_blank" rel="noopener noreferrer">Message {coachName} on WhatsApp</a> : <>Message {coachName}</>} to change it.</span>}
                    {!okMove && okCancel && <span className="t-xs dim">Too close to move in the app.</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="t-xs dim" style={{ marginTop: 10 }}>Book at least {type.noticeHours} hours ahead, up to {type.perWeek} a week. Your training days are marked with a dot.</p>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
