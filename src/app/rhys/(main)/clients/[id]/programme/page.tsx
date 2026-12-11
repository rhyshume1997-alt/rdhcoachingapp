import { notFound } from "next/navigation";
import { ClientTemplateBar } from "@/components/live/Templates";
import { LoggedVolume, ProgrammeDesigner } from "@/components/live/VolumePanel";
import { requireCoach } from "@/server/auth";
import { getClient, listExercises, loadProgramme } from "@/server/live/coach";
import { programmeOrigin, templateChoices } from "@/server/live/templates";
import { loadRanges, loggedWeeks, muscleMap } from "@/server/live/volume";

export const metadata = { title: "Programme" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ loaded?: string }> }) {
  const s = await requireCoach();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await getClient(s, id);
  if (!c) notFound();
  const [prog, lib, origin, choices, muscles, ranges, logged] = await Promise.all([
    loadProgramme(s, id), listExercises(s), programmeOrigin(s, id), templateChoices(s), muscleMap(s), loadRanges(s), loggedWeeks(s, id),
  ]);
  const current = prog.draft ?? prog.published?.body ?? null;
  return (
    <>
      <p className="lv-lead">{prog.draft ? "Editing your draft." : prog.published ? `Editing from version ${prog.published.version}. Nothing changes for ${c.name} until you publish.` : "Write it, then publish."}</p>
      <section className="lv-sec">
        <ClientTemplateBar clientId={id} name={c.name} origin={origin} choices={choices} canCopy={!!current} programmeName={current?.name ?? "Programme"} />
        {/* loading a template into the draft starts the editor afresh */}
        <ProgrammeDesigner key={sp.loaded ?? "editor"} clientId={id} clientName={c.name} muscles={muscles} ranges={ranges}
          library={lib.filter((e) => !e.archived).map((e) => ({ id: e.id, name: e.name, pattern: e.pattern }))}
          initial={current} publishedVersion={prog.published?.version ?? null} hasDraft={!!prog.draft} />
      </section>
      <section className="lv-sec" aria-label="Last 4 weeks done">
        <h2 className="d-s">Last 4 weeks done</h2>
        <LoggedVolume weeks={logged.weeks} sets={logged.sets} planned={prog.published?.body ?? null} muscles={muscles} ranges={ranges} name={c.name} />
      </section>
    </>
  );
}
