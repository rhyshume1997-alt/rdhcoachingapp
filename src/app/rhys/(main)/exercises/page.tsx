import { ExerciseEditor } from "@/components/live/ExerciseEditor";
import { requireCoach } from "@/server/auth";
import { listExercises } from "@/server/live/coach";

export const metadata = { title: "Exercises" };

export default async function Page() {
  const s = await requireCoach();
  const lib = await listExercises(s);
  return (
    <>
      <div className="mh"><div><div className="label">Your library</div><h1 className="d-xl" style={{ margin: "8px 0 0" }}>Exercises</h1><div className="sub">{lib.length} exercises. Your own names, cues and demo links.</div></div></div>
      <section className="lv-sec"><ExerciseEditor exercises={lib} /></section>
    </>
  );
}
