import { calendarFeed } from "@/domain/coaching/calendar";
import { coachForCalendarToken } from "@/server/auth";
import { isLive } from "@/server/env";
import { feedEvents } from "@/server/live/calendar";

export const dynamic = "force-dynamic";

/**
 * Rhys's bookings for his phone calendar, at a private link (/api/calendar/<token>.ics). Only the
 * token's SHA-256 is stored; a wrong or old token gets a plain 404. First names and session types
 * only, never cached anywhere along the way.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const shut = { "cache-control": "private, no-store" };
  if (!isLive()) return new Response("Not found", { status: 404, headers: shut });
  const { token } = await params;
  const coach = await coachForCalendarToken(token.replace(/\.ics$/, ""));
  if (!coach) return new Response("Not found", { status: 404, headers: shut });
  return new Response(calendarFeed(await feedEvents(coach)), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="rdh-bookings.ics"',
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}
