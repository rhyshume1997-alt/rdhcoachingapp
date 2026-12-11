import { ExerciseEditor } from "@/components/live/ExerciseEditor";
import { requireCoach } from "@/server/auth";
import { listExercises } from "@/server/live/coach";

export const metadata = { title: "Exercises" };

export default async function Page() {
  const s = await requireCoach();
  const lib = await listExercises(s);
  // the editor draws the page header, so Add exercise can sit in its top-right slot
  return <ExerciseEditor exercises={lib} />;
}
