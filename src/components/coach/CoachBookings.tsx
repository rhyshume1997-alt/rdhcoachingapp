"use client";

import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./bookings.css";
import { CoachRail } from "./CoachRail";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { addDays, slotsForDay, toggleBlock, toggleDay, weekdayOf, type Hours, type SessionType } from "@/domain/coaching/booking";
import { coachClients } from "@/prototype/fixtures";
import { DEMO_NOW } from "@/prototype/automations-store";
import { resetBooking, useBooking } from "@/prototype/booking-store";

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const nameOf = (id?: string) => coachClients.find((c) => c.id === id)?.name ?? "Client";
const shortName = (id?: string) => { const [f, l] = nameOf(id).split(" "); return l ? `${f} ${l[0]}.` : f!; };
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const hoursText = (hours: Hours[], weekday: number) => hours.filter((h) => h.weekday === weekday).map((h) => `${h.from}-${h.to}`).join(", ");
function parseHours(text: string, weekday: number): Hours[] | null {
  if (!text.trim()) return [];
  const out: Hours[] = [];
  for (const part of text.split(",")) {
    const m = part.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/);
    if (!m) return null;
    const from = `${m[1]}:${m[2]}`, to = `${m[3]}:${m[4]}`;
    if (to <= from) return null;
    out.push({ weekday, from, to });
  }
  return out;
}

/** Rhys's diary: who's booked, what's free, and greying out what isn't. */
export function CoachBookings({ week }: { week: number }) {
  const router = useRouter();
  const [s, setS, hydrated] = useBooking();
  const { emit } = useFeedback();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const monday = addDays(addDays(DEMO_NOW.date, 1 - weekdayOf(DEMO_NOW.date)), 7 * week);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const pt = s.types.find((t) => t.id === "pt") ?? s.types[0];
  const cols = days.map((d) => ({ d, slots: pt ? slotsForDay(s, pt.id, d, DEMO_NOW, { coach: true }) : [] }));
  const times = [...new Set(cols.flatMap((c) => c.slots.map((x) => x.start)))].sort();
  const calls = s.bookings.filter((b) => b.status === "booked" && b.typeId !== pt?.id && b.date >= days[0]! && b.date <= days[6]!);
  const patchType = (id: string, p: Partial<SessionType>) => setS((x) => ({ ...x, types: x.types.map((t) => (t.id === id ? { ...t, ...p } : t)) }));

  return (
    <div className="cw cs cu au bkc">
      <CoachRail current="bookings" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Sessions</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Bookings</h1>
            <div className="sub">Tap a free slot to grey it out, tap it again to open it. Clients see it as &quot;Not available&quot;, never why.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetBooking(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        {!hydrated || !pt ? <div style={{ minHeight: 400 }} /> : (
          <div className="au-cols bkc-cols">
            <div>
              <div className="bkc-nav">
                <button className="btn btn-line t-xs" disabled={week <= 0} onClick={() => router.replace(`/coach/bookings?week=${week - 1}`)}>← Week before</button>
                <span className="label">{fmt(days[0]!, { day: "numeric", month: "short" })} – {fmt(days[6]!, { day: "numeric", month: "short" })}</span>
                <button className="btn btn-line t-xs" onClick={() => router.replace(`/coach/bookings?week=${week + 1}`)}>Week after →</button>
              </div>
              <div className="bkc-grid" role="grid" aria-label={`${pt.name}s, week of ${fmt(days[0]!, { day: "numeric", month: "long" })}`} style={{ gridTemplateColumns: `56px repeat(7, minmax(0, 1fr))` }}>
                <div />
                {cols.map(({ d, slots }) => {
                  const dayBlocked = s.blocks.some((b) => b.date === d && !b.from);
                  return (
                    <div key={d} className="bkc-dh" role="columnheader">
                      <b>{DAY_NAMES[weekdayOf(d) - 1]} {fmt(d, { day: "numeric" })}</b>
                      {slots.length > 0 && d >= DEMO_NOW.date && (
                        <button className="bkc-dayb" onClick={() => { emit("selection"); setS(toggleDay(s, d, `bl_${Date.now().toString(36)}`)); flash(dayBlocked ? "Day open again." : "Whole day greyed out."); }}>
                          {dayBlocked ? "Open day" : "Grey out day"}
                        </button>
                      )}
                    </div>
                  );
                })}
                {times.map((t) => (
                  <div key={t} style={{ display: "contents" }} role="row">
                    <div className="bkc-t num">{t}</div>
                    {cols.map(({ d, slots }) => {
                      const x = slots.find((y) => y.start === t);
                      if (!x) return <div key={d} className="bkc-c none" />;
                      if (x.state === "taken") {
                        const bk = s.bookings.find((y) => y.id === x.bookingId);
                        const ty = s.types.find((y) => y.id === bk?.typeId);
                        return <div key={d} className="bkc-c taken" role="gridcell" title={nameOf(x.clientId)}><b>{shortName(x.clientId)}</b><span>{ty?.name ?? pt.name}{bk && bk.start !== x.start ? ` ${bk.start}` : ""}</span></div>;
                      }
                      if (x.state === "past") return <div key={d} className="bkc-c past" role="gridcell" />;
                      const dayBlocked = s.blocks.some((b) => b.date === d && !b.from);
                      return (
                        <button
                          key={d}
                          role="gridcell"
                          className={`bkc-c ${x.state}`}
                          disabled={dayBlocked}
                          aria-label={`${fmt(d, { weekday: "long", day: "numeric" })} ${t}: ${x.state === "blocked" ? "greyed out, tap to open" : "free, tap to grey out"}`}
                          onClick={() => { emit("selection"); setS(toggleBlock(s, d, x.start, x.end, `bl_${Date.now().toString(36)}`)); }}
                        >
                          {x.state === "blocked" ? "Greyed out" : "Free"}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              {calls.length > 0 && (
                <div className="bkc-calls">
                  <div className="label">Other bookings this week</div>
                  {calls.map((b) => <div key={b.id} className="t-s"><b>{nameOf(b.clientId)}</b> · {s.types.find((t) => t.id === b.typeId)?.name} · {fmt(b.date, { weekday: "short", day: "numeric" })} {b.start}</div>)}
                </div>
              )}
            </div>
            <aside className="au-side">
              <section className="au-box" aria-label="Session types">
                <div className="label">What clients can book</div>
                {s.types.map((t) => (
                  <div key={t.id} className="bkc-type">
                    <label className="au-email"><input type="checkbox" checked={t.on} onChange={(e) => patchType(t.id, { on: e.target.checked })} aria-label={`Open ${t.name} for booking`} /><span>{t.name}</span></label>
                    <div className="bkc-nums">
                      <label className="cs-field"><span>Minutes</span><input type="number" min={10} max={180} step={5} value={t.minutes} onChange={(e) => patchType(t.id, { minutes: Number(e.target.value) })} /></label>
                      <label className="cs-field"><span>Book ahead (h)</span><input type="number" min={0} max={168} value={t.noticeHours} onChange={(e) => patchType(t.id, { noticeHours: Number(e.target.value) })} /></label>
                      <label className="cs-field"><span>Cancel up to (h)</span><input type="number" min={0} max={168} value={t.cancelHours} onChange={(e) => patchType(t.id, { cancelHours: Number(e.target.value) })} aria-label={`${t.name}: cancel up to hours before`} /></label>
                      <label className="cs-field"><span>A week</span><input type="number" min={1} max={14} value={t.perWeek} onChange={(e) => patchType(t.id, { perWeek: Number(e.target.value) })} aria-label={`${t.name}: most a week`} /></label>
                    </div>
                  </div>
                ))}
              </section>
              <HoursBox hours={s.hours} onSave={(weekday, hs) => { setS((x) => ({ ...x, hours: [...x.hours.filter((h) => h.weekday !== weekday), ...hs] })); flash(`${DAY_NAMES[weekday - 1]} hours saved.`); }} />
            </aside>
          </div>
        )}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

function HoursBox({ hours, onSave }: { hours: Hours[]; onSave: (weekday: number, hs: Hours[]) => void }) {
  const [draft, setDraft] = useState<Record<number, string>>({});
  return (
    <section className="au-box" aria-label="Your hours">
      <div className="label">Your hours</div>
      <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>Like 06:00-10:00, 16:00-20:00. Blank means closed.</p>
      {DAY_NAMES.map((n, i) => {
        const wd = i + 1;
        const v = draft[wd] ?? hoursText(hours, wd);
        const parsed = parseHours(v, wd);
        return (
          <label key={n} className="bkc-hours">
            <span>{n}</span>
            <input value={v} aria-label={`${n} hours`} onChange={(e) => setDraft((d) => ({ ...d, [wd]: e.target.value }))} onBlur={() => { if (parsed && draft[wd] !== undefined) { onSave(wd, parsed); setDraft((d) => { const { [wd]: _, ...rest } = d; return rest; }); } }} />
            {!parsed && <em className="co-bad">Use HH:MM-HH:MM</em>}
          </label>
        );
      })}
    </section>
  );
}
