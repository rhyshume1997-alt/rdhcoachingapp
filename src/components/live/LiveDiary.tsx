"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CoachBookingsView } from "@/components/coach/CoachBookingsView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import type { SessionType } from "@/domain/coaching/booking";
import { cancelBookingAction, saveHoursAction, saveTypesAction, toggleBlockAction } from "@/server/actions/coach";
import type { Diary } from "@/server/live/booking";

const blank = (): SessionType => ({ id: `new_${Date.now().toString(36)}`, name: "PT session", minutes: 60, where: "", noticeHours: 12, cancelHours: 24, perWeek: 2, tierIds: [], on: true });

/** Rhys's live diary. Greying out and hours save straight away; session types save with the button. */
export function LiveDiary({ diary, week }: { diary: Diary; week: number }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useTransition();
  const [types, setTypes] = useState(diary.setup.types);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  useEffect(() => { if (!dirty) setTypes(diary.setup.types); }, [diary.setup.types, dirty]);
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });

  return (
    <div className="cs cu au bkc">
      <CoachBookingsView
        setup={{ ...diary.setup, types }} now={diary.now} hydrated week={week} editNames
        onWeek={(w) => router.push(`/rhys/bookings?week=${w}`)}
        nameOf={(id) => (id && diary.names[id]) || "Client"}
        onToggleBlock={(d, from, to) => run(() => toggleBlockAction(d, from, to))}
        onToggleDay={(d) => run(() => toggleBlockAction(d, null, null))}
        onPatchType={(id, p) => { setTypes((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))); setDirty(true); setMsg({}); }}
        onSaveHours={(weekday, hs) => run(async () => {
          const r = await saveHoursAction(weekday, hs.map((h) => ({ from: h.from, to: h.to })));
          if (!r.ok) setMsg({ error: r.error });
        })}
        onCancelBooking={(id, label) => { if (confirm(`Cancel ${label}? They'll see it's cancelled in the app.`)) run(() => cancelBookingAction(id)); }}
        typesFooter={
          <div style={{ marginTop: 12 }}>
            <button className="cs-link" onClick={() => { setTypes((ts) => [...ts, blank()]); setDirty(true); }}>+ Add a session type</button>
            <div className="lv-acts" style={{ marginTop: 10, alignItems: "center" }}>
              <button className="btn btn-accent" disabled={pending || !dirty} onClick={() => start(async () => {
                const r = await saveTypesAction(types);
                if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
                emit("success"); setDirty(false); setMsg({ ok: "Saved. Clients see the change now." });
                router.refresh();
              })}>{pending ? "Saving…" : "Save session types"}</button>
              {msg.ok && <span className="lv-msg ok" role="status">{msg.ok}</span>}
              {msg.error && <span className="lv-msg err" role="alert">{msg.error}</span>}
            </div>
          </div>
        }
      />
    </div>
  );
}
