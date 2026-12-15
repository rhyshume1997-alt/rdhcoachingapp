import { notFound } from "next/navigation";
import { PageHead, DAILY } from "@/components/live/PageHead";
import { GroupEditor } from "@/components/live/GroupsRhys";
import { requireCoach } from "@/server/auth";
import { loadGroup } from "@/server/live/groups";
import { loadProgramme } from "@/server/live/group-programme";
import { GroupProgramme } from "@/components/live/GroupProgramme";

export const metadata = { title: "Group" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const group = await loadGroup(s, id);
  if (!group) notFound();
  const prog = await loadProgramme(s, id);
  return (
    <>
      <PageHead back={{ href: "/rhys/groups", label: "Groups" }} eyebrow={DAILY} title={group.name} sub="Adding people doesn't email anyone. They stay your clients, and their own logs stay their own." />
      {prog && <GroupProgramme groupId={id} programme={prog.programme} calls={prog.calls} members={group.members.length} />}
      <GroupEditor group={group} />
    </>
  );
}
