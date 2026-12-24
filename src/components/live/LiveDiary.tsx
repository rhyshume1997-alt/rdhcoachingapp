"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CoachBookingsView } from "@/components/coach/CoachBookingsView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { addDays, weekdayOf, type SessionType } from "@/domain/coaching/booking";
import { cancelBookingAction, saveHoursAction, saveTypesAction, toggleBlockAction } from "@/server/actions/coach";
import { coachMoveBookingAction } from "@/server/actions/calendar";
import type { Diary } from "@/server/live/booking";
import type { TimeOff } from "@/server/live/calendar";
import type { WhatsAppContact } from "@/server/live/contact";
import { DiaryBookingDrawer } from "./DiaryBookingDrawer";
import { CalendarFeedBox, TimeOffBox } from "./RhysAvailability";
import { WhatsAppBox } from "./WhatsAppBox";

const blank = (): SessionType => ({ id: `new_${Date.now().toString(36)}`, name: "PT session", minutes: 60, where: "", noticeHours: 12, cancelHours: 24, perWeek: 2, tierIds: [], on: true });

/** Rhys's live diary. Greying out and hours save straight away; session types save with the button. */
export function LiveDiary({ diary, week, timeOff, feedMadeAt, whatsapp, openBooking, settingsOpen }: { diary: Diary; week: number; timeOff: TimeOff[]; feedMadeAt: string | null; whatsapp: WhatsAppContact; openBooking?: string; settingsOpen?: boolean }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [types, setTypes] = useState(diary.setup.types);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const nameOf = (id?: string) => (id && diary.names[id]) || "Client";
  // a booking opened from a link (Today's sessions): its move-or-cancel drawer is open from the start
  const [open, setOpen] = useState<{ id: string; label: string } | null>(() => {
    const bk = openBooking ? diary.setup.bookings.find((b) => b.id === openBooking && b.status === "booked") : undefined;
    if (!bk) return null;
    const day = new Date(`${bk.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return { id: bk.id, label: `${nameOf(bk.clientId)}, ${diary.setup.types.find((t) => t.id === bk.typeId)?.name ?? "Session"}, ${day} ${bk.start}` };
  });
  useEffect(() => { if (!dirty) setTypes(diary.setup.types); }, [diary.setup.types, dirty]);
  // The booking actions revalidate this route and return the updated diary in the same response.
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); });

  return (
    <div className="cs cu au bkc">
      <CoachBookingsView
        setup={{ ...diary.setup, types }} now={diary.now} hydrated week={week} editNames settingsOpen={settingsOpen}
        onWeek={(w) => router.push(`/rhys/bookings?week=${w}`)}
        nameOf={nameOf}
        onToggleBlock={(d, from, to) => run(() => toggleBlockAction(d, from, to))}
        onToggleDay={(d) => run(() => toggleBlockAction(d, null, null))}
        onPatchType={(id, p) => { setTypes((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))); setDirty(true); setMsg({}); }}
        onSaveHours={(weekday, hs) => new Promise<void>((done) => run(async () => {
          try {
            const r = await saveHoursAction(weekday, hs.map((h) => ({ from: h.from, to: h.to })));
            if (!r.ok) setMsg({ error: r.error });
          } finally { done(); }
        }))}
        onCancelBooking={(id, label) => { emit("selection"); setOpen({ id, label }); }}
        settingsExtra={<><WhatsAppBox contact={whatsapp} /><TimeOffBox items={timeOff} today={diary.now.date} /><CalendarFeedBox madeAt={feedMadeAt} /></>}
        typesFooter={
          <div style={{ marginTop: 12 }}>
            <button className="cs-link" onClick={() => { setTypes((ts) => [...ts, blank()]); setDirty(true); }}>+ Add a session type</button>
            <div className="lv-acts" style={{ marginTop: 10, alignItems: "center" }}>
              <button className="btn btn-accent" disabled={pending || !dirty} onClick={() => start(async () => {
                const r = await saveTypesAction(types);
                if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
                emit("success"); setDirty(false); setMsg({ ok: "Saved. Clients see the change now." });
              })}>{pending ? "Saving…" : "Save session types"}</button>
              {msg.ok && <span className="lv-msg ok" role="status">{msg.ok}</span>}
              {msg.error && <span className="lv-msg err" role="alert">{msg.error}</span>}
            </div>
          </div>
        }
      />
      <DiaryBookingDrawer
        setup={diary.setup} now={diary.now} lastDay={addDays(addDays(diary.now.date, 1 - weekdayOf(diary.now.date)), 7 * week + 27)} bookingId={open?.id ?? null} label={open?.label ?? ""} nameOf={nameOf}
        onClose={() => setOpen(null)}
        onMove={async (id, date, startAt) => {
          const r = await coachMoveBookingAction(id, date, startAt);
          if (!r.ok) return r.error;
          setOpen(null);
          return null;
        }}
        onCancel={async (id) => { await cancelBookingAction(id); setOpen(null); }}
      />
    </div>
  );
}
