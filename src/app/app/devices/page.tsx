import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { Devices } from "@/components/client/DeviceSteps";
import { londonDate } from "@/server/env";
import { requireClient } from "@/server/auth";

export const metadata = { title: "Connected devices" };

export default async function Page() {
  await requireClient();
  const day = londonDate();
  return <ClientShell active="more" live>
    <PageHeader back={{ href: "/app/more", label: "More" }} title="Connected devices" />
    <Devices day={day} />
  </ClientShell>;
}
