"use client";

import { useEffect, useState, type ReactNode } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./bookings.css";
import { Drawing } from "@/components/brand/Drawing";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { addDays, slotsForDay, weekdayOf, type BookingSetup, type Hours, type Now, type SessionType } from "@/domain/coaching/booking";

// grid labels need odd shapes ("8", "Tuesday 8"); everything else uses fmtDate
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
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

export interface CoachBookingsViewProps {
  setup: BookingSetup;
  now: Now;
  hydrated: boolean;
  week: number;
  onWeek: (week: number) => void;
  nameOf: (clientId?: string) => string;
  onToggleBlock: (date: string, from: string, to: string) => void;
  onToggleDay: (date: string) => void;
  onPatchType: (id: string, patch: Partial<SessionType>) => void;
  /** may return a promise: the typed hours stay on screen, marked Saving…, until it settles */
  onSaveHours: (weekday: number, hours: Hours[]) => void | Promise<unknown>;
  /** Rhys cancels someone's booking (live) */
  onCancelBooking?: (id: string, label: string) => void;
  /** under the session types, e.g. Add and Save (live) */
  typesFooter?: ReactNode;
  /** let Rhys rename types and say where they happen (live) */
  editNames?: boolean;
  /** more settings beside the hours, e.g. time off and the calendar feed (live) */
  settingsExtra?: ReactNode;
}

/** Rhys's diary: who's booked, what's free, and greying out what isn't. */
export function CoachBookingsView({ setup: s, now, hydrated, week, onWeek, nameOf, onToggleBlock, onToggleDay, onPatchType, onSaveHours, onCancelBooking, typesFooter, editNames = false, settingsExtra }: CoachBookingsViewProps) {
  const { emit } = useFeedback();
  const shortName = (id?: string) => { const [f, l] = nameOf(id).split(" "); return l ? `${f} ${l[0]}.` : f!; };
  const monday = addDays(addDays(now.date, 1 - weekdayOf(now.date)), 7 * week);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const pt = s.types.find((t) => t.id === "pt") ?? s.types.find((t) => t.on) ?? s.types[0];
  const cols = days.map((d) => ({ d, slots: pt ? slotsForDay(s, pt.id, d, now, { coach: true }) : [] }));
  const times = [...new Set(cols.flatMap((c) => c.slots.map((x) => x.start)))].sort();
  const calls = s.bookings.filter((b) => b.status === "booked" && b.typeId !== pt?.id && b.date >= days[0]! && b.date <= days[6]!);
  const patchType = onPatchType;
  // session types and hours sit behind Settings; open to start with if there's nothing to book yet
  const [settings, setSettings] = useState(!pt);
  if (!hydrated) return <div style={{ minHeight: 400 }} />;

  return (
          <div className="bkc-cols">
            <div>
              <div className="bkc-nav">
                <button className="btn btn-line t-xs" disabled={week <= 0} onClick={() => onWeek(week - 1)}>← Week before</button>
                <span className="label">{fmt(days[0]!, { day: "numeric", month: "short" })} – {fmt(days[6]!, { day: "numeric", month: "short" })}</span>
                <button className="btn btn-line t-xs" onClick={() => onWeek(week + 1)}>Week after →</button>
              </div>
              {!pt && <><Drawing name="calendar" size={96} /><p className="t-s muted">Add a session type in Settings below and your diary shows here.</p></>}
              {pt && <div className="bkc-grid" role="grid" aria-label={`${pt.name}s, week of ${fmt(days[0]!, { day: "numeric", month: "long" })}`} style={{ gridTemplateColumns: `56px repeat(7, minmax(0, 1fr))` }}>
                <div />
                {cols.map(({ d, slots }) => {
                  const dayBlocked = s.blocks.some((b) => b.date === d && !b.from);
                  return (
                    <div key={d} className={`bkc-dh${d === now.date ? " today" : ""}`} role="columnheader" aria-current={d === now.date ? "date" : undefined}>
                      <b>{DAY_NAMES[weekdayOf(d) - 1]} {fmt(d, { day: "numeric" })}</b>
                      {slots.length > 0 && d >= now.date && (
                        <button className="bkc-dayb" onClick={() => { emit("selection"); onToggleDay(d); }}>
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
                        const label = `${nameOf(x.clientId)}, ${ty?.name ?? pt.name}, ${fmt(d, { weekday: "long", day: "numeric", month: "long" })} ${bk?.start ?? x.start}`;
                        if (onCancelBooking && bk) return <button key={d} className="bkc-c taken" role="gridcell" title={nameOf(x.clientId)} aria-label={`${label}. Click to move or cancel it`} onClick={() => onCancelBooking(bk.id, label)}><b>{shortName(x.clientId)}</b><span>{ty?.name ?? pt.name}{bk.start !== x.start ? ` ${bk.start}` : ""}</span></button>;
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
                          aria-label={`${fmt(d, { weekday: "long", day: "numeric" })} ${t}: ${x.state === "blocked" ? "greyed out, click to open" : "free, click to grey out"}`}
                          onClick={() => { emit("selection"); onToggleBlock(d, x.start, x.end); }}
                        >
                          {x.state === "blocked" ? <><span className="bkc-long">Greyed out</span><span className="bkc-short">Off</span></> : "Free"}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>}
              {calls.length > 0 && (
                <div className="bkc-calls">
                  <div className="label">Other bookings this week</div>
                  {calls.map((b) => {
                    const label = `${nameOf(b.clientId)}, ${s.types.find((t) => t.id === b.typeId)?.name}, ${fmt(b.date, { weekday: "long", day: "numeric", month: "long" })} ${b.start}`;
                    return <div key={b.id} className="t-s"><b>{nameOf(b.clientId)}</b> · {s.types.find((t) => t.id === b.typeId)?.name} · {fmt(b.date, { weekday: "short", day: "numeric" })} {b.start}{onCancelBooking && <> · <button className="cs-link" onClick={() => onCancelBooking(b.id, label)}>Move or cancel</button></>}</div>;
                  })}
                </div>
              )}
            </div>
            <details className="lv-disc bkc-settings" open={settings} onToggle={(e) => setSettings((e.currentTarget as HTMLDetailsElement).open)}>
              <summary><Chevron />Settings<span className="t-xs dim" style={{ fontWeight: 400 }}>What clients can book, and your hours</span></summary>
              <div className="bkc-set-cols">
              <section className="au-box" aria-label="Session types">
                <div className="label">What clients can book</div>
                {s.types.map((t) => (
                  <div key={t.id} className="bkc-type">
                    <label className="au-email"><input type="checkbox" checked={t.on} onChange={(e) => patchType(t.id, { on: e.target.checked })} aria-label={`Open ${t.name} for booking`} /><span>{t.name}</span></label>
                    {editNames && (
                      <div className="bkc-nums">
                        <label className="cs-field"><span>Name</span><input value={t.name} maxLength={40} onChange={(e) => patchType(t.id, { name: e.target.value })} aria-label="Session name" /></label>
                        <label className="cs-field"><span>Where</span><input value={t.where} maxLength={80} onChange={(e) => patchType(t.id, { where: e.target.value })} aria-label={`${t.name || "Session"}: where`} /></label>
                      </div>
                    )}
                    <div className="bkc-nums">
                      <label className="cs-field"><span>Minutes</span><input type="number" min={10} max={180} step={5} value={t.minutes} onChange={(e) => patchType(t.id, { minutes: Number(e.target.value) })} /></label>
                      <label className="cs-field"><span>Book ahead (h)</span><input type="number" min={0} max={168} value={t.noticeHours} onChange={(e) => patchType(t.id, { noticeHours: Number(e.target.value) })} /></label>
                      <label className="cs-field"><span>Cancel up to (h)</span><input type="number" min={0} max={168} value={t.cancelHours} onChange={(e) => patchType(t.id, { cancelHours: Number(e.target.value) })} aria-label={`${t.name}: cancel up to hours before`} /></label>
                      <label className="cs-field"><span>A week</span><input type="number" min={1} max={14} value={t.perWeek} onChange={(e) => patchType(t.id, { perWeek: Number(e.target.value) })} aria-label={`${t.name}: most a week`} /></label>
                    </div>
                  </div>
                ))}
                {typesFooter}
              </section>
              <HoursBox hours={s.hours} onSave={onSaveHours} />
              {settingsExtra}
              </div>
            </details>
          </div>
  );
}

function HoursBox({ hours, onSave }: { hours: Hours[]; onSave: (weekday: number, hs: Hours[]) => void | Promise<unknown> }) {
  // what Rhys typed stays on screen while it saves, and until the saved hours come back the same;
  // it never flicks back to the old hours in between
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState<Record<number, boolean>>({});
  const drop = (wd: number) => setDraft((d) => { const { [wd]: _, ...rest } = d; return rest; });
  useEffect(() => {
    setDraft((d) => {
      let changed = false;
      const next = { ...d };
      for (const [k, v] of Object.entries(d)) {
        const wd = Number(k), parsed = parseHours(v, wd);
        if (!saving[wd] && parsed && hoursText(parsed, wd) === hoursText(hours, wd)) { delete next[wd]; changed = true; }
      }
      return changed ? next : d;
    });
  }, [hours, saving]);
  const save = (wd: number, parsed: Hours[]) => {
    setSaving((x) => ({ ...x, [wd]: true }));
    Promise.resolve(onSave(wd, parsed)).catch(() => undefined).finally(() => {
      setSaving((x) => ({ ...x, [wd]: false }));
      // a demo save (no promise) has already changed the hours: nothing to wait for
    });
  };
  return (
    <section className="au-box" aria-label="Your hours">
      <div className="label">Your hours</div>
      <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>When you&apos;re in and clients can book. Like 06:00-10:00, 16:00-20:00. Blank means closed.</p>
      {DAY_NAMES.map((n, i) => {
        const wd = i + 1;
        const v = draft[wd] ?? hoursText(hours, wd);
        const parsed = parseHours(v, wd);
        return (
          <label key={n} className="bkc-hours">
            <span>{n}</span>
            <input value={v} aria-label={`${n} hours`} onChange={(e) => setDraft((d) => ({ ...d, [wd]: e.target.value }))} onBlur={() => { if (parsed && draft[wd] !== undefined) { if (hoursText(parsed, wd) === hoursText(hours, wd)) drop(wd); else save(wd, parsed); } }} />
            {!parsed && <em className="co-bad">Use HH:MM-HH:MM</em>}
            {parsed && saving[wd] && <em className="t-xs dim" role="status">Saving…</em>}
          </label>
        );
      })}
    </section>
  );
}

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
