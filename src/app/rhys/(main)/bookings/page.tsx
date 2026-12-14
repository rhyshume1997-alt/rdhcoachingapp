import { LiveDiary } from "@/components/live/LiveDiary";
import { DAILY, PageHead } from "@/components/live/PageHead";
import { addDays, weekdayOf } from "@/domain/coaching/booking";
import { calendarFeedMadeAt, requireCoach } from "@/server/auth";
import { together } from "@/server/db";
import { loadDiary, londonNow } from "@/server/live/booking";
import { listTimeOff } from "@/server/live/calendar";

export const metadata = { title: "Bookings" };

export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string; booking?: string }> }) {
  const s = await requireCoach();
  const who = { userId: s.userId, role: "coach" as const };
  const sp = await searchParams;
  const w = Math.max(0, Math.min(52, Math.trunc(Number(sp.week ?? 0)) || 0));
  const today = londonNow().date;
  const monday = addDays(addDays(today, 1 - weekdayOf(today)), 7 * w);
  // four weeks of bookings, so one can be moved a few weeks on from here
  const [diary, timeOff, feedMadeAt] = await together(who, () => Promise.all([loadDiary(who, monday, 28), listTimeOff(who), calendarFeedMadeAt(who)]));
  return (
    <>
      <PageHead eyebrow={DAILY} title="Bookings" sub={<>Click a free slot to grey it out, click it again to open it. Click a booking to move or cancel it. Clients see greyed-out time as busy, never why. Greying out never cancels a booking. Holidays go in Time off, under Settings.</>} />
      {/* ?booking=<id> (from Today) opens that booking straight away, if it's in the diary Rhys can see */}
      <LiveDiary diary={diary} week={w} timeOff={timeOff} feedMadeAt={feedMadeAt} openBooking={typeof sp.booking === "string" ? sp.booking : undefined} />
    </>
  );
}
