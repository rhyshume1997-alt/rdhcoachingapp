import { notFound } from "next/navigation";
import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { StrengthTest } from "@/components/live/StrengthTest";
import { requireClient } from "@/server/auth";
import { loadMyTest } from "@/server/live/group-strength";

export const metadata = { title: "Strength test" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireClient();
  const { id } = await params;
  const t = await loadMyTest({ userId: s.userId, role: "client", clientId: s.clientId }, id);
  if (!t) notFound();
  return (
    <ClientShell active="more" live>
      <PageHeader title="Strength test" back={{ href: "/app/group", label: t.groupName }} />
      <StrengthTest t={t} />
    </ClientShell>
  );
}
