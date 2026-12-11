"use client";

import { useRouter } from "next/navigation";
import { BookCalendarView } from "@/components/client/BookCalendarView";
import { bookAction, cancelMyBookingAction } from "@/server/actions/client";
import { moveBookingAction } from "@/server/actions/calendar";
import type { MyCalendar } from "@/server/live/calendar";

/** The live booking calendar. Postgres decides; the screen just asks and shows the answer. */
export function LiveBook({ data, me }: { data: MyCalendar; me: string }) {
  const router = useRouter();
  return (
    <BookCalendarView
      setup={data.setup} me={me} now={data.now} monday={data.monday} weeks={data.weeks} trainingDays={data.trainingDays} coachName={data.coachName} whatsapp={data.whatsapp} live
      onBook={async (type, day, start) => {
        const r = await bookAction(type.id, day, start);
        router.refresh();
        return r.ok ? null : r.error;
      }}
      onMove={async (b, day, start) => {
        const r = await moveBookingAction(b.id, day, start);
        router.refresh();
        return r.ok ? null : r.error;
      }}
      onCancel={async (b) => {
        const r = await cancelMyBookingAction(b.id);
        router.refresh();
        return r.ok ? null : r.error;
      }}
    />
  );
}
