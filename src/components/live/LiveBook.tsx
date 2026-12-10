"use client";

import { useRouter } from "next/navigation";
import { BookView } from "@/components/client/BookView";
import { bookAction, cancelMyBookingAction } from "@/server/actions/client";
import type { MyBooking } from "@/server/live/booking";

/** The live booking screen. Postgres decides; the screen just asks and shows the answer. */
export function LiveBook({ data, me }: { data: MyBooking; me: string }) {
  const router = useRouter();
  return (
    <BookView
      setup={data.setup} me={me} now={data.now} hydrated coachName={data.coachName} whatsapp={data.whatsapp} live
      onBook={async (type, day, start) => {
        const r = await bookAction(type.id, day, start);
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
