import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/live/PageHead";
import { TemplateApply } from "@/components/live/TemplateApply";
import { TemplateDetails, TemplateUsers } from "@/components/live/Templates";
import { ProgrammeDesigner } from "@/components/live/VolumePanel";
import { usageWords } from "@/domain/coaching/templates";
import { fmtDate } from "@/lib/dates";
import { requireCoach } from "@/server/auth";
import { listExercises } from "@/server/live/coach";
import { getTemplate } from "@/server/live/templates";
import { loadRanges, muscleMap } from "@/server/live/volume";

export const metadata = { title: "Programme template" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ apply?: string }> }) {
  const s = await requireCoach();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [t, lib, muscles, ranges] = await Promise.all([getTemplate(s, "programme", id), listExercises(s), muscleMap(s), loadRanges(s)]);
  if (!t) notFound();
  const { summary: sm } = t;
  const applying = sp.apply != null && !!sm.version && !sm.archived;
  const base = `/rhys/templates/programme/${id}`;
  const needUpdate = sm.usage.older + sm.usage.edited;
  return (
    <>
      <PageHead back={{ href: "/rhys/templates", label: "Programme templates" }} eyebrow="Template"
        title={<>{sm.name}{sm.archived && <span className="chip">Archived</span>}</>}
        sub={[sm.version ? `v${sm.version}, saved ${fmtDate(sm.savedAt)}` : "Not saved as a version yet", usageWords(sm.usage)].join(" · ")}
        action={sm.version && !sm.archived ? (applying ? <Link className="btn btn-ghost" href={base}>Close</Link> : <Link className="btn btn-accent" href={`${base}?apply`}>Apply to clients</Link>) : null} />
      {sm.note && <p className="lv-lead">{sm.note}</p>}
      {sm.archived && <p className="lv-banner">Archived. It can&apos;t be applied until you bring it back. Clients keep what they&apos;ve got.</p>}

      {applying && (
        <section className="lv-sec lv-panel" aria-label="Apply">
          <h2 className="d-s">{sp.apply === "update" ? "Update them" : "Apply to clients"}</h2>
          <TemplateApply kind="programme" id={id} version={sm.version!} lines={t.lines} tiers={t.tiers} preset={sp.apply === "update" ? "update" : null} />
        </section>
      )}

      <section className="lv-sec" aria-label="Who's on it">
        <div className="ck-h">
          <h2 className="d-s" style={{ margin: "0 0 12px" }}>Who&apos;s on it</h2>
          {needUpdate > 0 && !sm.archived && !applying && <Link className="btn btn-line btn-sm" href={`${base}?apply=update`}>Update them</Link>}
        </div>
        <TemplateUsers kind="programme" usage={sm.usage} version={sm.version ?? 0} />
      </section>

      <section className="lv-sec" aria-label="Programme">
        <h2 className="d-s">Programme</h2>
        <p className="lv-lead" style={{ marginTop: 0, marginBottom: 12 }}>
          {t.draft ? "Editing your draft. " : sm.version ? `Editing from v${sm.version}. ` : ""}Saving a version changes nobody&apos;s programme. Clients only get it when you apply it.
        </p>
        <ProgrammeDesigner clientId="" clientName="each client" template={{ id }} muscles={muscles} ranges={ranges}
          library={lib.filter((e) => !e.archived).map((e) => ({ id: e.id, name: e.name, pattern: e.pattern }))}
          initial={t.draft ?? t.body} publishedVersion={sm.version} hasDraft={!!t.draft} />
      </section>

      <section className="lv-sec" aria-label="Details">
        <h2 className="d-s">Details</h2>
        <TemplateDetails kind="programme" id={id} name={sm.name} note={sm.note} archived={sm.archived} />
      </section>
    </>
  );
}
