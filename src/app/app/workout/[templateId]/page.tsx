import { notFound } from "next/navigation";
import { LiveWorkout } from "@/components/live/LiveWorkout";
import { requireClient } from "@/server/auth";
import { getWorkoutData } from "@/server/live/client";
import { ownerKeyFor } from "@/server/live/owner";

export const metadata = { title: "Workout" };

export default async function Page({ params }: { params: Promise<{ templateId: string }> }) {
  const s = await requireClient();
  const { templateId } = await params;
  const data = await getWorkoutData({ userId: s.userId, role: "client", clientId: s.clientId }, templateId);
  if (!data) notFound();
  return <LiveWorkout data={data} ownerKey={ownerKeyFor(s.userId)} />;
}
