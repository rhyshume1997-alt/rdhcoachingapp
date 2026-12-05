import { WorkoutComplete } from "@/components/client/WorkoutComplete";

export const metadata = { title: "Session complete" };

export default async function Page({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  return <WorkoutComplete sessionId={s} />;
}
