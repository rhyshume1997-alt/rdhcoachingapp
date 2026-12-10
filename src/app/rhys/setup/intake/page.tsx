import { IntakeEditor } from "@/components/live/IntakeEditor";
import { requireCoach } from "@/server/auth";
import { loadIntake } from "@/server/live/questions";

export const metadata = { title: "Initial Q&A" };

export default async function Page() {
  const s = await requireCoach();
  return <IntakeEditor initial={await loadIntake(s)} />;
}
