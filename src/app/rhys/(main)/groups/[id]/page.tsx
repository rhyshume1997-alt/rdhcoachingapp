import { notFound } from "next/navigation";
import { PageHead, DAILY } from "@/components/live/PageHead";
import { GroupEditor } from "@/components/live/GroupsRhys";
import { requireCoach } from "@/server/auth";
import { loadGroup } from "@/server/live/groups";
import { loadProgramme, pendingLogins } from "@/server/live/group-programme";
import { loadSetup } from "@/server/live/coach";
import Link from "next/link";
import { loadNudges } from "@/server/live/group-nudges";
import { GroupNudges } from "@/components/live/GroupNudges";
import { GroupLogins } from "@/components/live/GroupLogins";
import { GroupProgramme } from "@/components/live/GroupProgramme";

export const metadata = { title: "Group" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const group = await loadGroup(s, id);
  if (!group) notFound();
  const prog = await loadProgramme(s, id);
  const nudges = prog ? await loadNudges(s, id) : null;
  const logins = prog ? { tiers: (await loadSetup(s)).setup.tiers, waiting: (await pendingLogins(s, id)).length } : null;
  return (
    <>
      <PageHead back={{ href: "/rhys/groups", label: "Groups" }} eyebrow={DAILY} title={group.name} sub="Adding people doesn't email anyone. They stay your clients, and their own logs stay their own." />
      {prog && <section className="lv-sec"><Link href={`/rhys/groups/${id}/overview`} className="btn btn-line">See how everyone's doing</Link></section>}
      {prog && <GroupProgramme groupId={id} programme={prog.programme} calls={prog.calls} members={group.members.length} />}
      {prog && logins && <GroupLogins groupId={id} groupName={group.name} tiers={logins.tiers} message={prog.programme.inviteMessage} waiting={logins.waiting} />}
      {nudges && <GroupNudges groupId={id} nudges={nudges} />}
      <GroupEditor group={group} />
    </>
  );
}
