import Link from "next/link";
import { NewTemplate } from "@/components/live/Templates";
import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { usageWords } from "@/domain/coaching/templates";
import { fmtDate } from "@/lib/dates";
import { requireCoach } from "@/server/auth";
import { listTemplates, type TemplateSummary } from "@/server/live/templates";
import "@/components/live/templates.css";

export const metadata = { title: "Programme templates" };

const href = (t: TemplateSummary) => `/rhys/templates/${t.kind === "programme" ? "programme" : "food"}/${t.id}`;

function Row({ t }: { t: TemplateSummary }) {
  return (
    <Link href={href(t)} className="tp-row">
      <span><div className="nm">{t.name}</div>{t.note && <div className="s">{t.note.length > 90 ? `${t.note.slice(0, 90)}…` : t.note}</div>}</span>
      <span className="u">{t.version ? `v${t.version}, saved ${fmtDate(t.savedAt)}` : "Draft, not saved yet"}{t.hasDraft && t.version ? " · draft open" : ""}<div className="s">{t.detail}</div></span>
      <span className="u">{usageWords(t.usage)}</span>
    </Link>
  );
}

function List({ title, items, empty }: { title: string; items: TemplateSummary[]; empty: string }) {
  return (
    <section className="lv-sec" aria-label={title}>
      <h2 className="d-s">{title}</h2>
      {items.length === 0 ? <p className="sub">{empty}</p> : (
        <div>
          <div className="tp-row th" aria-hidden><span>Name</span><span>Version</span><span>Who&apos;s on it</span></div>
          {items.map((t) => <Row key={t.id} t={t} />)}
        </div>
      )}
    </section>
  );
}

/**
 * Programmes and food targets Rhys writes once and gives to as many clients as he likes. Each one
 * keeps its versions, and shows who's on it and who's on an older one.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const s = await requireCoach();
  const [{ programmes, targets }, sp] = await Promise.all([listTemplates(s), searchParams]);
  const adding = sp.new != null;
  const archived = [...programmes, ...targets].filter((t) => t.archived);
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Programme templates"
        sub="Write a programme or food targets once, then give it to as many clients as you like."
        action={!adding && <Link className="btn btn-accent" href="/rhys/templates?new">New template</Link>} />
      {adding && <section className="lv-sec"><NewTemplate /></section>}
      <List title="Programmes" items={programmes.filter((t) => !t.archived)} empty="None yet. Make one here, or use Save as a template on a client's Programme tab." />
      <List title="Food targets" items={targets.filter((t) => !t.archived)} empty="None yet." />
      {archived.length > 0 && (
        <section className="lv-sec" aria-label="Archived">
          <details className="lv-disc">
            <summary className="label" style={{ cursor: "pointer" }}>Archived ({archived.length})</summary>
            <div style={{ marginTop: 8 }}>{archived.map((t) => <Row key={t.id} t={t} />)}</div>
          </details>
        </section>
      )}
    </>
  );
}
