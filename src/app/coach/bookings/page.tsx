import { CoachBookings } from "@/components/coach/CoachBookings";

export const metadata = { title: "Bookings" };

export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const sp = await searchParams;
  const n = Number(sp.week ?? "1");
  return <CoachBookings week={Number.isFinite(n) && n >= 0 && n < 52 ? Math.floor(n) : 1} />;
}
