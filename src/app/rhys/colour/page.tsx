import { redirect } from "next/navigation";
import { FirstColour } from "@/components/live/FirstColour";
import "@/components/client/onboarding.css";
import { requireCoach } from "@/server/auth";
import { myPref } from "@/server/live/prefs";

export const metadata = { title: "Pick your colour" };

/** Straight after setup, once: pick a colour or skip. After that it's in Settings. */
export default async function Page() {
  const s = await requireCoach();
  if (await myPref(s)) redirect("/rhys");
  return (
    <main className="auth rh-first">
      <FirstColour then="/rhys" where="Settings" />
    </main>
  );
}
