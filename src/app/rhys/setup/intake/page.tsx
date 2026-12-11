import { IntakeEditor } from "@/components/live/IntakeEditor";
import { requireCoach } from "@/server/auth";
import { loadIntake } from "@/server/live/questions";
import { railCounts } from "@/server/live/today";

export const metadata = { title: "Initial Q&A" };

export default async function Page() {
  const s = await requireCoach();
  const [initial, counts] = await Promise.all([loadIntake(s), railCounts(s)]);
  return <IntakeEditor initial={initial} counts={counts} />;
}
