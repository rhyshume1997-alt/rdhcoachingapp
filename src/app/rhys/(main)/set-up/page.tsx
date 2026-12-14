import Link from "next/link";
import { PageHead } from "@/components/live/PageHead";
import { SETUP_PAGES } from "@/components/live/setup-pages";
import { requireCoach } from "@/server/auth";
import { ClientTourSwitch, ShowMeRound } from "@/components/live/WalkthroughSettings";
import { clientTourOn } from "@/server/live/walkthrough";
import { listSnippets } from "@/server/live/snippets";
import { SnippetList } from "@/components/live/RhysForms";

export const metadata = { title: "Set up" };

/** Everything Rhys sets once and changes now and then, one tap each. */
export default async function Page() {
  const s = await requireCoach();
  const [tourOn, snippets] = await Promise.all([clientTourOn(s), listSnippets(s)]);
  return (
    <>
      <PageHead title="Set up" sub="The things you set once and change now and then. Pick one." />
      <nav className="su-grid" aria-label="Set up">
        {SETUP_PAGES.map((p) => (
          <Link key={p.href} href={p.href} className="su-tile">
            <p.icon size={26} />
            <b>{p.name}</b>
            <span>{p.line}</span>
          </Link>
        ))}
      </nav>
      {/* the first-login walkthrough: Rhys's own again, and whether new clients get theirs */}
      <section className="lv-sec" aria-label="Showing people round">
        <h2 className="d-s">Showing people round</h2>
        <ClientTourSwitch initial={tourOn} />
        <p style={{ marginTop: 14 }}><ShowMeRound /></p>
      </section>
      {/* what Rhys pastes into check-in replies again and again */}
      <section className="lv-sec" aria-label="Saved replies" id="saved-replies">
        <h2 className="d-s">Saved replies</h2>
        <p className="sub" style={{ marginTop: -6 }}>Pick one from Saved replies above any check-in reply and it goes in where your cursor is. Tap one here to change or delete it.</p>
        <SnippetList snippets={snippets} />
      </section>
    </>
  );
}
