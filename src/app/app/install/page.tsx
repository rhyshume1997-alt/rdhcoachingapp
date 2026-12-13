import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { DeviceCode } from "@/components/live/LiveAccount";
import { InstallApp } from "@/components/live/InstallApp";
import { InstallLater } from "@/components/live/InstallLater";
import { requireClient } from "@/server/auth";

export const metadata = { title: "Add to home screen" };

export default async function Page() {
  await requireClient();
  return (
    <ClientShell active="today" live>
      <PageHeader back={{ href: "/app", label: "Today" }} title="Home screen" lede="Put the app on your home screen and it opens with one tap, full screen, like any other app." />
      <section className="section">
        <InstallApp codeBelow />
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">Signing in on the home-screen app</span></div>
        <p className="t-s muted">On iPhone the home-screen app signs in separately. Open it, and if it asks, get a code here and type it in.</p>
        <DeviceCode />
        <div className="sec-gap" />
        <InstallLater />
      </section>
    </ClientShell>
  );
}
