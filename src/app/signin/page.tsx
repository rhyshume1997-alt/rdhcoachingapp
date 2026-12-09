import { redirect } from "next/navigation";
import { SignInLive } from "@/components/live/AuthForms";
import { canEmailSignIn, getSession, needsSetup } from "@/server/auth";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  if (await needsSetup()) redirect("/setup");
  const s = await getSession();
  if (s) redirect(s.role === "coach" ? "/rhys" : "/app");
  const { as } = await searchParams;
  return <SignInLive rhys={as === "rhys"} canEmail={canEmailSignIn()} />;
}
