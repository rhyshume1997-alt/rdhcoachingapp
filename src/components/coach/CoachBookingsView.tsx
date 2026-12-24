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
  /** Settings open from the start: a link came here for one of them (live) */
  settingsOpen?: boolean;
}

/** Rhys's diary: who's booked, what's free, and greying out what isn't. */
export function CoachBookingsView({ setup: s, now, hydrated, week, onWeek, nameOf, onToggleBlock, onToggleDay, onPatchType, onSaveHours, onCancelBooking, typesFooter, editNames = false, settingsExtra, settingsOpen = false }: CoachBookingsViewProps) {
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
  const [settings, setSettings] = useState(settingsOpen || !pt);
  if (!hydrated) return <div style={{ minHeight: 400 }} />;

  return (
          <div className="bkc-cols">
            <div>
              <div className="bkc-nav">
                <button className="cal-arrow" aria-label="Week before" disabled={week <= 0} onClick={() => onWeek(week - 1)}>‹</button>
                <div className="bkc-wk">
                  <b>{week === 0 ? "This week" : week === 1 ? "Next week" : week === -1 ? "Last week" : `In ${week} weeks`}</b>
                  <span className="num">{fmt(days[0]!, { day: "numeric", month: "short" })} – {fmt(days[6]!, { day: "numeric", month: "short" })}</span>
                </div>
                <button className="cal-arrow" aria-label="Week after" onClick={() => onWeek(week + 1)}>›</button>
              </div>
              {!pt && <><Drawing name="calendar" size={96} /><p className="t-s muted">Add a session type in Settings below and your diary shows here.</p></>}
              {pt && <div className="bkc-grid" role="grid" aria-label={`${pt.name}s, week of ${fmt(days[0]!, { day: "numeric", month: "long" })}`} style={{ gridTemplateColumns: `56px repeat(7, minmax(0, 1fr))` }}>
                <div />
                {cols.map(({ d, slots }) => {
                  const dayBlocked = s.blocks.some((b) => b.date === d && !b.from);
                  return (
                    <div key={d} className={`bkc-dh${d === now.date ? " today" : ""}`} role="columnheader" aria-current={d === now.date ? "date" : undefined}>
                      <span className="bkc-dw">{DAY_NAMES[weekdayOf(d) - 1]}</span>
                      <b className="bkc-dn">{fmt(d, { day: "numeric" })}</b>
                      {slots.length > 0 && d >= now.date && (
                        <button className="bkc-dayb" onClick={() => { emit("selection"); onToggleDay(d); }}>
                          {dayBlocked ? "Open" : "Grey out"}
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
                    return <div key={b.id} className="t-s"><b>{nameOf(b.clientId)}</b>, {s.types.find((t) => t.id === b.typeId)?.name}, {fmt(b.date, { weekday: "short", day: "numeric" })} {b.start}{onCancelBooking && <>, <button className="cs-link" onClick={() => onCancelBooking(b.id, label)}>Move or cancel</button></>}</div>;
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

// times to pick from, every half hour
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const sameHours = (a: Hours[], b: Hours[]) => a.length === b.length && a.every((h, i) => h.from === b[i]!.from && h.to === b[i]!.to);
const okHours = (hs: Hours[]) => hs.every((h, i) => h.to > h.from && (i === 0 || h.from >= hs[i - 1]!.to));
const fmtTime = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h! % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h! < 12 ? "am" : "pm"}`; };

function HoursBox({ hours, onSave }: { hours: Hours[]; onSave: (weekday: number, hs: Hours[]) => void | Promise<unknown> }) {
  // what Rhys picked stays on screen while it saves, and until the saved hours come back the same;
  // it never flicks back to the old hours in between
  const [draft, setDraft] = useState<Record<number, Hours[]>>({});
  const [saving, setSaving] = useState<Record<number, boolean>>({});
  const savedFor = (wd: number) => hours.filter((h) => h.weekday === wd).sort((a, b) => a.from.localeCompare(b.from));
  useEffect(() => {
    setDraft((d) => {
      let changed = false;
      const next = { ...d };
      for (const [k, v] of Object.entries(d)) {
        const wd = Number(k);
        if (!saving[wd] && sameHours(v, savedFor(wd))) { delete next[wd]; changed = true; }
      }
      return changed ? next : d;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours, saving]);
  const change = (wd: number, hs: Hours[]) => {
    setDraft((d) => ({ ...d, [wd]: hs }));
    if (!okHours(hs)) return; // shown as a problem; saved once it's fixed
    setSaving((x) => ({ ...x, [wd]: true }));
    Promise.resolve(onSave(wd, hs)).catch(() => undefined).finally(() => setSaving((x) => ({ ...x, [wd]: false })));
  };
  return (
    <section className="au-box" aria-label="Your hours">
      <div className="label">Your hours</div>
      <p className="t-xs dim" style={{ margin: "6px 0 12px" }}>When you&apos;re in and clients can book. Tick a day to open it, then pick the times.</p>
      <div className="hr-days">
        {DAY_NAMES.map((n, i) => {
          const wd = i + 1;
          const hs = draft[wd] ?? savedFor(wd);
          const open = hs.length > 0;
          const set = (k: number, part: "from" | "to", v: string) => change(wd, hs.map((h, x) => x === k ? { ...h, [part]: v } : h));
          return (
            <div key={n} className={`hr-day${open ? " open" : ""}`}>
              <label className="hr-name"><input type="checkbox" checked={open} aria-label={`${n} open`} onChange={(e) => change(wd, e.target.checked ? [{ weekday: wd, from: "09:00", to: "17:00" }] : [])} /><span>{n}</span></label>
              {!open ? <span className="hr-closed">Closed</span> : (
                <div className="hr-ranges">
                  {hs.map((h, k) => (
                    <div key={k} className="hr-range">
                      <select aria-label={`${n} from${k ? ` ${k + 1}` : ""}`} value={h.from} onChange={(e) => set(k, "from", e.target.value)}>{TIMES.map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select>
                      <span className="hr-to">to</span>
                      <select aria-label={`${n} to${k ? ` ${k + 1}` : ""}`} value={h.to} onChange={(e) => set(k, "to", e.target.value)}>{TIMES.filter((t) => t !== "00:00").map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select>
                      {hs.length > 1 && <button type="button" className="hr-x" aria-label={`Remove ${n} ${fmtTime(h.from)} to ${fmtTime(h.to)}`} onClick={() => change(wd, hs.filter((_, x) => x !== k))}>×</button>}
                    </div>
                  ))}
                  {!okHours(hs) && <em className="co-bad">Each time has to end after it starts, and not overlap the one before.</em>}
                  {okHours(hs) && saving[wd] && <em className="t-xs dim" role="status">Saving…</em>}
                  {hs.length < 3 && <button type="button" className="hr-add" onClick={() => { const last = hs[hs.length - 1]!; const from = TIMES.find((t) => t > last.to) ?? "20:00"; const to = TIMES.find((t) => t > from && t >= addHours(from, 2)) ?? "23:30"; change(wd, [...hs, { weekday: wd, from, to }]); }}>+ Add another time</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const addHours = (t: string, n: number) => `${String(Math.min(23, Number(t.slice(0, 2)) + n)).padStart(2, "0")}:${t.slice(3)}`;

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
