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
import { spring } from "@/lib/motion/tokens";
import { toggleBlock, toggleDay } from "@/domain/coaching/booking";
import { CoachBookingsView } from "./CoachBookingsView";
import { coachClients } from "@/prototype/fixtures";
import { DEMO_NOW } from "@/prototype/automations-store";
import { resetBooking, useBooking } from "@/prototype/booking-store";

const nameOf = (id?: string) => coachClients.find((c) => c.id === id)?.name ?? "Client";

/** Rhys's diary: who's booked, what's free, and greying out what isn't. */
export function CoachBookings({ week }: { week: number }) {
  const router = useRouter();
  const [s, setS, hydrated] = useBooking();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };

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
        <CoachBookingsView
          setup={s} now={DEMO_NOW} hydrated={hydrated} week={week} onWeek={(w) => router.replace(`/coach/bookings?week=${w}`)} nameOf={nameOf}
          onToggleBlock={(d, from, to) => setS(toggleBlock(s, d, from, to, `bl_${Date.now().toString(36)}`))}
          onToggleDay={(d) => { const was = s.blocks.some((b) => b.date === d && !b.from); setS(toggleDay(s, d, `bl_${Date.now().toString(36)}`)); flash(was ? "Day open again." : "Whole day greyed out."); }}
          onPatchType={(id, p) => setS((x) => ({ ...x, types: x.types.map((t) => (t.id === id ? { ...t, ...p } : t)) }))}
          onSaveHours={(weekday, hs) => { setS((x) => ({ ...x, hours: [...x.hours.filter((h) => h.weekday !== weekday), ...hs] })); flash(`${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekday - 1]} hours saved.`); }}
        />
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
