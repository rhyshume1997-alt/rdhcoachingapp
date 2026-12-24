import Link from "next/link";
import {revalidatePath} from "next/cache";
import {requireCoach} from "@/server/auth";
import {activityFeed} from "@/server/live/activity";
import {activityPath,markAllRead} from "@/server/live/reminders";
import {PhonePush} from "@/components/live/LiveReminders";
import {pushConfigured,vapidPublicKey} from "@/server/push";
import {fmtDate} from "@/lib/dates";

async function mark(){
  "use server";
  await markAllRead(await requireCoach());
  revalidatePath("/rhys/activity");
  revalidatePath("/rhys");
}
export default async function Activity(){
  const coach=await requireCoach();
  const notes=await activityFeed(coach);
  return <div className="read-trends">
    <Link href="/rhys" className="lv-link">Back to Today</Link>
    <h1>Activity</h1>
    <details className="review-fold"><summary>Phone notifications</summary>
      <PhonePush who="rhys" ready={pushConfigured()} vapidKey={pushConfigured()?vapidPublicKey():""}/>
    </details>
    <div className="read-row"><small>Latest 100, Last 14 days</small>
      <form action={mark}><button className="lv-link">Mark all read</button></form></div>
    {notes.length===0 && <p>No recent activity.</p>}
    {notes.map(n=>{
      const kind=n.kind.replace(/^activity_/,"");
      // lines from before names went in the sentence have the name and the action in two parts
      const old=n.kind.startsWith("activity_") && !/[.]$/.test(n.title);
      const line=<span>{old ? <><b>{n.title}</b> {n.body}</> : <><b>{n.title}</b> {n.body!=="It's on their page." && <span className="dim">{n.body}</span>}</>}<small>{fmtDate(n.at,"time")}{n.unread?", New":""}</small></span>;
      return n.client ? <Link className="read-row" key={n.id} href={activityPath(n.client,kind,n.ref)}>{line}</Link> : <div className="read-row" key={n.id}>{line}</div>;
    })}
  </div>;
}
