import { InviteLive } from "@/components/live/AuthForms";
import { peekInvite } from "@/server/auth";

export const metadata = { title: "Join", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await peekInvite(token);
  return <InviteLive token={token} name={inv?.name ?? null} />;
}
