import { ClientShell } from "@/components/client/ClientShell";
import { List, ListRow, PageHeader } from "@/components/client/ui/Ui";
import { LIVE_MORE } from "@/components/client/nav-items";
import { I } from "@/components/client/icons";
import { requireClient } from "@/server/auth";

export const metadata = { title: "More" };

/** The More tab: everything that isn't Today, Train, Food or Progress, one big row each. */
export default async function Page() {
  await requireClient();
  return (
    <ClientShell active="more" live>
      <PageHeader title="More" />
      <section className="section">
        <List>
          {LIVE_MORE.map((m) => <ListRow key={m.href} href={m.href} icon={m.icon} title={m.title} sub={m.sub} />)}
        </List>
      </section>
      {/* the first-login walkthrough, any time: it opens on Today */}
      <section className="section" aria-label="Help">
        <List>
          <ListRow href="/app?tour=1" icon={I.info} title="Show me round again" sub="A quick look at where everything is" />
        </List>
      </section>
    </ClientShell>
  );
}
