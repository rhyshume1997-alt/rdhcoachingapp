import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { Devices } from "@/components/client/DeviceSteps";
import { londonDate } from "@/server/env";
import { stepHabitToday } from "@/server/live/client";
import { requireClient } from "@/server/auth";

export const metadata = { title: "Connected devices" };

export default async function Page() {
  const s = await requireClient();
  const day = londonDate();
  const habit = await stepHabitToday({ userId: s.userId, clientId: s.clientId, role: "client" }, day);
  return <ClientShell active="more" live>
    <PageHeader back={{ href: "/app/more", label: "More" }} title="Connected devices" />
    <Devices day={day} habit={habit} />
  </ClientShell>;
}
