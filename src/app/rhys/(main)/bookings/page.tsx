import { LiveDiary } from "@/components/live/LiveDiary";
import { CoachHeader } from "@/components/live/CoachIdentity";
import { addDays, weekdayOf } from "@/domain/coaching/booking";
import { calendarFeedMadeAt, requireCoach } from "@/server/auth";
import { together } from "@/server/db";
import { loadDiary, londonNow } from "@/server/live/booking";
import { listTimeOff } from "@/server/live/calendar";
import { whatsappContact } from "@/server/live/contact";

export const metadata = { title: "Bookings" };

export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string; booking?: string; settings?: string }> }) {
  const s = await requireCoach();
  const who = { userId: s.userId, role: "coach" as const };
  const sp = await searchParams;
  const w = Math.max(0, Math.min(52, Math.trunc(Number(sp.week ?? 0)) || 0));
  const today = londonNow().date;
  const monday = addDays(addDays(today, 1 - weekdayOf(today)), 7 * w);
  // four weeks of bookings, so one can be moved a few weeks on from here
  const [diary, timeOff, feedMadeAt, whatsapp] = await together(who, () => Promise.all([loadDiary(who, monday, 28), listTimeOff(who), calendarFeedMadeAt(who), whatsappContact(who)]));
  return (
    <>
      <CoachHeader title="Bookings" summary="Your diary and availability" />
      <details className="coach-diary-help">
        <summary>How to manage your diary</summary>
        <p>Tap a free slot to block it. Tap again to reopen it. Clients see busy time without a reason. Existing bookings stay in place.</p>
        <p>Open a booking to move or cancel it. For holidays, go to Settings and choose Time off.</p>
      </details>
      {/* ?booking=<id> (from Today) opens that booking straight away, if it's in the diary Rhys can see */}
      <LiveDiary diary={diary} week={w} timeOff={timeOff} feedMadeAt={feedMadeAt} whatsapp={whatsapp} settingsOpen={sp.settings !== undefined} openBooking={typeof sp.booking === "string" ? sp.booking : undefined} />
    </>
  );
}
