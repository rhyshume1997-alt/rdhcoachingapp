import { fmtDate } from "@/lib/dates";
import type { NoticeRow } from "@/server/live/payments";

/**
 * What Rhys reads about one notice, on Today, Payments and the client's page. Never the reason on
 * Today; the Payments page and the client's page show it if they gave one.
 */
export function noticeLines(n: NoticeRow, today: string): { main: string; stripe: string | null; warn: boolean } {
  if (n.withdrawnAt) return { main: `Gave notice on ${fmtDate(n.givenOn, "day")}, then withdrew it on ${fmtDate(n.withdrawnAt, "day")}.`, stripe: null, warn: false };
  if (n.endsOn < today) return { main: `Coaching ended on ${fmtDate(n.endsOn, "year")}.`, stripe: null, warn: false };
  const main = n.endsOn === today ? `Gave notice on ${fmtDate(n.givenOn, "day")}. Coaching ends today.` : `Gave notice on ${fmtDate(n.givenOn, "day")}. Coaching ends on ${fmtDate(n.endsOn, "long")}.`;
  if (n.other && !n.stripe.subscription) return { main, stripe: "They pay you another way, so there's nothing to stop in Stripe.", warn: false };
  if (!n.stripe.subscription || n.rule === "month") return { main, stripe: "The app has no billing date for them. Stop their payment in Stripe yourself.", warn: true };
  if (n.stripe.cancelAt === n.endsOn) return { main, stripe: "Stripe stops their payments then.", warn: false };
  return { main, stripe: "Stripe isn't set to stop yet. Check their subscription in Stripe.", warn: true };
}
