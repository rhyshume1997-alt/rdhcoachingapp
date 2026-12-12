import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/live/PageHead";
import { TemplateApply } from "@/components/live/TemplateApply";
import { TargetTemplateEditor, TemplateDetails, TemplateUsers } from "@/components/live/Templates";
import { usageWords } from "@/domain/coaching/templates";
import { fmtDate } from "@/lib/dates";
import { requireCoach } from "@/server/auth";
import { getTemplate, STARTER_TARGETS } from "@/server/live/templates";

export const metadata = { title: "Food targets template" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ apply?: string }> }) {
  const s = await requireCoach();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const t = await getTemplate(s, "targets", id);
  if (!t) notFound();
  const { summary: sm } = t;
  const applying = sp.apply != null && !!sm.version && !sm.archived;
  const base = `/rhys/templates/food/${id}`;
  const needUpdate = sm.usage.older + sm.usage.edited;
  return (
    <>
      <PageHead back={{ href: "/rhys/templates", label: "Programme templates" }} eyebrow="Template"
        title={<>{sm.name}{sm.archived && <span className="chip">Archived</span>}</>}
        sub={[sm.version ? `Food targets, v${sm.version}, saved ${fmtDate(sm.savedAt)}` : "Food targets", usageWords(sm.usage)].join(" · ")}
        action={sm.version && !sm.archived ? (applying ? <Link className="btn btn-ghost" href={base}>Close</Link> : <Link className="btn btn-accent" href={`${base}?apply`}>Apply to clients</Link>) : null} />
      {sm.note && <p className="lv-lead">{sm.note}</p>}
      {sm.archived && <p className="lv-banner">Archived. It can&apos;t be applied until you bring it back. Clients keep what they&apos;ve got.</p>}

      {applying && (
        <section className="lv-sec lv-panel" aria-label="Apply">
          <h2 className="d-s">{sp.apply === "update" ? "Update them" : "Apply to clients"}</h2>
          <TemplateApply kind="targets" id={id} version={sm.version!} lines={t.lines} tiers={t.tiers} preset={sp.apply === "update" ? "update" : null} />
        </section>
      )}

      <section className="lv-sec" aria-label="Who's on it">
        <div className="ck-h">
          <h2 className="d-s" style={{ margin: "0 0 12px" }}>Who&apos;s on it</h2>
          {needUpdate > 0 && !sm.archived && !applying && <Link className="btn btn-line btn-sm" href={`${base}?apply=update`}>Update them</Link>}
        </div>
        <TemplateUsers kind="targets" usage={sm.usage} version={sm.version ?? 0} />
      </section>

      <section className="lv-sec" aria-label="Targets">
        <h2 className="d-s">Targets</h2>
        <p className="lv-lead" style={{ marginTop: 0, marginBottom: 12 }}>Saving a version changes nobody&apos;s targets. Clients only get them when you apply it.</p>
        <TargetTemplateEditor id={id} initial={t.body ?? STARTER_TARGETS} version={sm.version} archived={sm.archived} />
      </section>

      <section className="lv-sec" aria-label="Details">
        <h2 className="d-s">Details</h2>
        <TemplateDetails kind="targets" id={id} name={sm.name} note={sm.note} archived={sm.archived} />
      </section>
    </>
  );
}
