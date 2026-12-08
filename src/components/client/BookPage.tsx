"use client";

import { ProtoBar } from "./ClientShell";
import { BookView } from "./BookView";
import { book, cancel } from "@/domain/coaching/booking";
import { DEMO_NOW } from "@/prototype/automations-store";
import { useBooking } from "@/prototype/booking-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The demo booking screen: Rhys's synthetic diary in localStorage. */
export function BookPage() {
  const [s, setS, hydrated] = useBooking();
  const [setup] = useCoachSetup();
  const tierId = setup.clientTier[DEMO_CLIENT_ID];
  const mine = { ...s, types: s.types.filter((t) => t.on && (!t.tierIds.length || (tierId && t.tierIds.includes(tierId)))) };
  return (
    <BookView
      setup={mine} me={DEMO_CLIENT_ID} now={DEMO_NOW} hydrated={hydrated} coachName="Rhys"
      protoBar={<ProtoBar items={[{ href: "/client/coach", label: "← Coach" }, { href: "/coach/bookings", label: "Rhys's diary →" }]} />}
      onBook={async (type, day, start) => {
        const r = book(s, DEMO_CLIENT_ID, tierId, type.id, day, start, DEMO_NOW, `bk_${Date.now().toString(36)}`);
        if (r.error) return r.error;
        setS(r.setup);
        logActivity(`You booked a ${type.name.toLowerCase()}`, `${fmtDay(day)}, ${start} · ${type.where}`);
        return null;
      }}
      onCancel={async (b, t) => {
        setS(cancel(s, b.id));
        logActivity(`You cancelled a ${t.name.toLowerCase()}`, `${fmtDay(b.date)}, ${b.start}`);
        return null;
      }}
    />
  );
}
