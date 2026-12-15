"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { useConfirm } from "@/components/ui/Confirm";
import { addGroupMembersAction, archiveGroupAction, createGroupAction, removeGroupMemberAction, saveGroupWordsAction } from "@/server/actions/coach";
import { groupProblem, GROUP_FOCUS_MAX, GROUP_NAME_MAX, GROUP_WELCOME_MAX } from "@/domain/coaching/groups";
import type { GroupDetail } from "@/server/live/groups";

/** Start a new group: a name, then straight to its page to add people. */
export function NewGroup() {
  const router = useRouter();
  const { emit } = useFeedback();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useSafeTransition();
  return (
    <form className="gp-new" onSubmit={(e) => {
      e.preventDefault();
      const problem = groupProblem({ name, welcome: "", focus: "" });
      if (problem) { emit("warning"); setErr(problem); return; }
      emit("confirm");
      start(async () => {
        const r = await createGroupAction({ name }).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
        if (!r.ok) { setErr(r.error); return; }
        router.push(`/rhys/groups/${r.id}`);
      });
    }}>
      <label>Group name<input value={name} maxLength={GROUP_NAME_MAX} placeholder="Spring block" onChange={(e) => { setName(e.target.value); setErr(null); }} /></label>
      <button className="btn btn-accent" disabled={busy || !name.trim()}>{busy ? "Making it" : "Make group"}</button>
      {err && <p className="gp-err" role="alert">{err}</p>}
    </form>
  );
}

/** Everything on one group's page: its words, a bulk add, and who's in it. */
export function GroupEditor({ group }: { group: GroupDetail }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [ask, confirmNode] = useConfirm();
  const [busy, start] = useSafeTransition();
  const [name, setName] = useState(group.name);
  const [welcome, setWelcome] = useState(group.welcome);
  const [focus, setFocus] = useState(group.focus);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const shown = useMemo(() => group.candidates.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())), [group.candidates, q]);
  const wordsSame = name === group.name && welcome === group.welcome && focus === group.focus;
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.id));

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleShown = () => setPicked((p) => { const n = new Set(p); for (const c of shown) allShown ? n.delete(c.id) : n.add(c.id); return n; });

  const saveWords = () => {
    const problem = groupProblem({ name, welcome, focus });
    if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
    emit("confirm");
    start(async () => {
      const r = await saveGroupWordsAction(group.id, { name, welcome, focus }).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };
  const addPicked = () => {
    const ids = [...picked];
    if (!ids.length) return;
    emit("confirm");
    start(async () => {
      const r = await addGroupMembersAction(group.id, ids).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      toast({ title: `${r.added} added`, body: r.already ? `${r.already} were already in.` : `They're in ${group.name} now. Nobody's been emailed.` });
      setPicked(new Set()); setQ(""); setMsg(null);
      router.refresh();
    });
  };
  const remove = async (id: string, who: string) => {
    if (!(await ask({ title: `Take ${who} out of ${group.name}?`, body: "They stay one of your clients. They just won't see this group any more.", yes: `Take ${who} out` }))) return;
    start(async () => {
      const r = await removeGroupMemberAction(group.id, id);
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      router.refresh();
    });
  };
  const archive = async () => {
    if (!(await ask({ title: `Archive ${group.name}?`, body: "Members stop seeing it. Your clients and their logs stay as they are.", yes: "Archive group" }))) return;
    start(async () => {
      const r = await archiveGroupAction(group.id);
      if (r.ok) router.push("/rhys/groups"); else setMsg({ ok: false, text: r.error });
    });
  };

  return (
    <>
      <section className="lv-sec">
        <h2 className="d-md">Words for the group</h2>
        <form className="gp-form" onSubmit={(e) => { e.preventDefault(); saveWords(); }}>
          <label>Name<input value={name} maxLength={GROUP_NAME_MAX} onChange={(e) => { setName(e.target.value); setMsg(null); }} /></label>
          <label>Welcome <span className="gp-hint">Pinned for everyone in the group</span>
            <textarea value={welcome} maxLength={GROUP_WELCOME_MAX} onChange={(e) => { setWelcome(e.target.value); setMsg(null); }} placeholder="Welcome in. Log your own numbers, and ask me anything on WhatsApp." />
          </label>
          <label>This week's focus <span className="gp-hint">Members see it on their group page</span>
            <textarea value={focus} maxLength={GROUP_FOCUS_MAX} onChange={(e) => { setFocus(e.target.value); setMsg(null); }} placeholder="Slow lowers on every rep." />
          </label>
          <div className="lv-acts">
            <button className="btn btn-accent btn-sm" disabled={busy || wordsSame}>{busy ? "Saving" : "Save"}</button>
            {msg && <span className={msg.ok ? "gp-ok" : "gp-err"} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
          </div>
        </form>
      </section>

      <section className="lv-sec">
        <h2 className="d-md">Add people <span className="gp-n">{group.candidates.length} not in yet</span></h2>
        {group.candidates.length === 0 ? <p className="muted">Everyone you coach is already in this group.</p> : (
          <>
            <div className="gp-tools">
              <input type="search" aria-label="Search your clients" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
              <button type="button" className="btn btn-line btn-sm" onClick={toggleShown} disabled={shown.length === 0}>{allShown ? "Clear these" : `Pick all ${shown.length}`}</button>
            </div>
            <ul className="gp-pick" aria-label="Your clients">
              {shown.map((c) => (
                <li key={c.id}>
                  <label className="gp-opt">
                    <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="gp-nm">{c.name}</span>
                    <span className="muted">{c.tierName ?? "No tier"}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="lv-acts">
              <button className="btn btn-accent" onClick={addPicked} disabled={busy || picked.size === 0}>{picked.size ? `Add ${picked.size} to ${group.name}` : "Pick people to add"}</button>
            </div>
          </>
        )}
      </section>

      <section className="lv-sec">
        <h2 className="d-md">In the group <span className="gp-n">{group.members.length}</span></h2>
        {group.members.length === 0 ? <p className="muted">Nobody yet. Pick people above and add them in one go.</p> : (
          <ul className="gp-members">
            {group.members.map((m) => (
              <li key={m.id} className="lv-row">
                <span><span className="t">{m.fullName}</span><span className="s">{[m.tierName, m.joined ? null : "Hasn't joined yet", m.status === "paused" ? "Paused" : null].filter(Boolean).join(" · ") || " "}</span></span>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(m.id, m.name)} aria-label={`Take ${m.fullName} out of the group`}>Take out</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lv-sec">
        <button className="btn btn-ghost btn-sm" onClick={archive} disabled={busy}>Archive this group</button>
      </section>
      {confirmNode}
    </>
  );
}
