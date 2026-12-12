import { DemoWorkout } from "@/components/client/DemoWorkout";
import { PlainPage } from "@/components/brand/PlainPage";

export const metadata = { title: "Workout" };

export default function Page() {
  // the logging screen stays plain: no paper grain, nothing extra to load
  return <><PlainPage /><DemoWorkout /></>;
}
