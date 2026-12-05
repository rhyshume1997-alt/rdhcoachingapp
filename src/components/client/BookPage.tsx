"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import "./book.css";
import "./reminders.css";
import "./onboarding.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import { addDays, book, canCancel, cancel, dayLabel, endOf, icsFor, slotsForDay, type Slot } from "@/domain/coaching/booking";
import { DEMO_NOW } from "@/prototype/automations-store";
import { useBooking } from "@/prototype/booking-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;
const DAYS = 14;
const fmtDay = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const STATE_TEXT: Record<Slot["state"], string> = { free: "Free", yours: "Yours", taken: "Taken", blocked: "Not available", too_soon: "Too soon", past: "" };

export function BookPage() {
  const [s, setS, hydrated] = useBooking();
  const [setup] = useCoachSetup();
  const { emit } = useFeedback();
  const toast = useToast();
  const tierId = setup.clientTier[ME];
  const types = s.types.filter((t) => t.on && (!t.tierIds.length || (tierId && t.tierIds.includes(tierId))));
  const [typeId, setTypeId] = useState(types[0]?.id ?? "pt");
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const days = Array.from({ length: DAYS }, (_, i) => addDays(DEMO_NOW.date, i));
  const firstFree = days.find((d) => type && dayLabel(slotsForDay(s, type.id, d, DEMO_NOW, { clientId: ME })).free > 0) ?? days[0]!;
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? firstFree;
  const [slot, setSlot] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!hydrated || !type) return <ClientShell active="coach"><div style={{ minHeight: 600 }} /></ClientShell>;

  const slots = slotsForDay(s, type.id, day, DEMO_NOW, { clientId: ME }).filter((x) => x.state !== "past");
  const mine = s.bookings.filter((b) => b.clientId === ME && b.status === "booked" && b.date >= DEMO_NOW.date).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  const doBook = () => {
    if (!slot) return;
    const r = book(s, ME, tierId, type.id, day, slot, DEMO_NOW, `bk_${Date.now().toString(36)}`);
    if (r.error) { setError(r.error); return; }
    emit("success");
    setS(r.setup);
    setSlot(null); setError(null);
    const when = `${fmtDay(day)}, ${slot}`;
    toast({ title: `Booked: ${when}`, body: "Rhys has it. Add it to your calendar below." });
    logActivity(`You booked a ${type.name.toLowerCase()}`, `${when} · ${type.where}`);
  };

  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client/coach", label: "← Coach" }, { href: "/coach/bookings", label: "Rhys's diary →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Book a session</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Book with Rhys</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Pick a day, then a time. Taken slots don&apos;t say who has them.</p>
      </section>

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
            const l = dayLabel(slotsForDay(s, type.id, d, DEMO_NOW, { clientId: ME }));
            return (
              <button key={d} role="option" aria-selected={d === day} className={`bk-day${l.free ? "" : " none"}`} onClick={() => { emit("selection"); setPicked(d); setSlot(null); setError(null); }}>
                <span className="bk-dw">{d === DEMO_NOW.date ? "Today" : fmtDay(d, { weekday: "short" })}</span>
                <span className="bk-dn num">{fmtDay(d, { day: "numeric" })}</span>
                <span className="bk-dl">{l.text}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="section" aria-label={`Times on ${fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}`}>
        <div className="sec-head"><span className="label">{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}</span></div>
        {slots.length === 0 ? <p className="fr-empty">Rhys isn&apos;t booking sessions this day.</p> : (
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
            <motion.div className="bk-confirm" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.snap}>
              <div className="rm-ol">{type.name}</div>
              <div className="t-s muted">{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}, {slot}–{slots.find((x) => x.start === slot)?.end} · {type.where}</div>
              {error && <p className="bk-err" role="alert">{error}</p>}
              <div className="st-go">
                <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={doBook}>Book it</Pressable>
                <button className="st-later" onClick={() => setSlot(null)}>Not this one</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Your bookings">
        <div className="sec-head"><span className="label">Your bookings</span></div>
        {mine.length === 0 ? <p className="fr-empty">Nothing booked yet.</p> : (
          <ul className="rm-list">
            {mine.map((b) => {
              const t = s.types.find((x) => x.id === b.typeId)!;
              const ics = `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(b, t, "Rhys"))}`;
              const ok = canCancel(s, b, DEMO_NOW);
              return (
                <li key={b.id}>
                  <div className="rm-t">{t.name}</div>
                  <div className="rm-b">{fmtDay(b.date, { weekday: "long", day: "numeric", month: "long" })}, {b.start}–{endOf(b)} · {t.where}</div>
                  <div className="bk-acts">
                    <a className="btn btn-line" href={ics} download={`rdh-${b.date}-${b.start.replace(":", "")}.ics`}>Add to calendar</a>
                    {ok ? (
                      confirmCancel === b.id ? (
                        <Pressable className="btn btn-line" feedback="confirm" onClick={() => {
                          setS(cancel(s, b.id)); setConfirmCancel(null);
                          toast({ title: "Cancelled", body: "The slot's free for someone else now." });
                          logActivity(`You cancelled a ${t.name.toLowerCase()}`, `${fmtDay(b.date)}, ${b.start}`);
                        }}>Yes, cancel it</Pressable>
                      ) : <button className="st-later" onClick={() => setConfirmCancel(b.id)}>Cancel</button>
                    ) : <span className="t-xs dim">Under {t.cancelHours} hours to go. Message Rhys to move it.</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
