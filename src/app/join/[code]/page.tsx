import { JoinInvite } from "@/components/auth/JoinInvite";

export const metadata = { title: "You're invited", referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinInvite code={code} />;
}
