import Link from "next/link";
import { LinkPending } from "@/components/live/LinkPending";
import { PageHead, DAILY } from "@/components/live/PageHead";
import { SetUpShred8 } from "@/components/live/GroupProgramme";
import { NewGroup } from "@/components/live/GroupsRhys";
import { requireCoach } from "@/server/auth";
import { listGroups } from "@/server/live/groups";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Groups" };

/** Group coaching: separate from his 1:1 clients. Rhys makes a group, adds a bundle of people at once, and writes the welcome and the week's focus. */
export default async function Page() {
  const s = await requireCoach();
  const groups = await listGroups(s);
  return (
    <>
      <PageHead eyebrow={DAILY} title="Groups" sub="Group coaching, separate from your 1:1 clients. Add a bundle of people at once, then write the welcome and this week's focus. Members only see their own group's words, never who else is in it." />
      <section className="lv-sec">
        <h2 className="d-md">Shred 8</h2>
        <SetUpShred8 />
      </section>
      <section className="lv-sec">
        <h2 className="d-md">New group</h2>
        <NewGroup />
      </section>
      <section className="lv-sec">
        <h2 className="d-md">Your groups</h2>
        {groups.length === 0 ? <p className="muted">No groups yet. Make one above.</p> : (
          <ul className="gp-list">
            {groups.map((g) => (
              <li key={g.id}>
                <Link href={`/rhys/groups/${g.id}`} prefetch={false} className="lv-row">
                  <span>
                    <span className="t">{g.name}</span>
                    <span className="s">{g.members === 1 ? "1 person" : `${g.members} people`}{g.focus ? ` · Focus set ${g.focusOn ? fmtDate(g.focusOn) : ""}` : " · No focus yet"}</span>
                  </span>
                  <LinkPending />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
