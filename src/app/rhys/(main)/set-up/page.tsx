import Link from "next/link";
import { PageHead } from "@/components/live/PageHead";
import { SETUP_PAGES } from "@/components/live/setup-pages";
import { requireCoach } from "@/server/auth";

export const metadata = { title: "Set up" };

/** Everything Rhys sets once and changes now and then, one tap each. */
export default async function Page() {
  await requireCoach();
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
    </>
  );
}
