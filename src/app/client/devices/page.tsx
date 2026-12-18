import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { Devices } from "@/components/client/DeviceSteps";
import { TODAY } from "@/prototype/fixtures";

export const metadata = { title: "Connected devices" };

export default async function Page() {

  return <ClientShell active="more">
    <PageHeader back={{ href: "/client/more", label: "More" }} title="Connected devices" />
    <Devices day={TODAY} demo />
  </ClientShell>;
}
