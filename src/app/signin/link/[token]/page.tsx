import { redirect } from "next/navigation";
import { EmailLinkLive } from "@/components/live/AuthForms";
import { getSession, peekEmailLink } from "@/server/auth";

export const metadata = { title: "Sign in", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Opening the link doesn't sign anyone in: mail scanners open links too. The button does. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const s = await getSession();
  if (s) redirect(s.role === "coach" ? "/rhys" : "/app");
  const { token } = await params;
  return <EmailLinkLive token={token} good={await peekEmailLink(token)} />;
}
