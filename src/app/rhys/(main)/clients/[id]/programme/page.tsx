import Link from "next/link";
import { notFound } from "next/navigation";
import { ProgrammeEditor } from "@/components/live/ProgrammeEditor";
import { requireCoach } from "@/server/auth";
import { getClient, listExercises, loadProgramme } from "@/server/live/coach";

export const metadata = { title: "Programme" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const c = await getClient(s, id);
  if (!c) notFound();
  const [prog, lib] = await Promise.all([loadProgramme(s, id), listExercises(s)]);
  return (
    <>
      <div className="mh">
        <div>
          <div className="label"><Link href={`/rhys/clients/${id}`} style={{ color: "inherit" }}>{c.name}</Link></div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Programme</h1>
          <div className="sub">{prog.draft ? "Editing your draft." : prog.published ? `Editing from v${prog.published.version}. Nothing changes for ${c.name} until you publish.` : "Write it, then publish."}</div>
        </div>
      </div>
      <section className="lv-sec">
        <ProgrammeEditor clientId={id} clientName={c.name} library={lib.filter((e) => !e.archived).map((e) => ({ id: e.id, name: e.name, pattern: e.pattern }))}
          initial={prog.draft ?? prog.published?.body ?? null} publishedVersion={prog.published?.version ?? null} hasDraft={!!prog.draft} />
      </section>
    </>
  );
}
