import { redirect } from "next/navigation";
import { SetupLive } from "@/components/live/AuthForms";
import { needsSetup } from "@/server/auth";

export const metadata = { title: "Set up" };
export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await needsSetup())) redirect("/signin?as=rhys");
  return <SetupLive />;
}
