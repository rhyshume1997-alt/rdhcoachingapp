import Link from "next/link";
import {notFound} from "next/navigation";
import {requireCoach} from "@/server/auth";
import {asUser,together} from "@/server/db";
import {trendData} from "@/server/live/coach-view";
import {getClient,listCheckins} from "@/server/live/coach";
import {habitsFor} from "@/server/live/questions";
import {checkinReview} from "@/server/live/review";
import {CheckinView} from "@/components/live/CheckinView";
import {DailyAnswersSection} from "@/components/live/DailyAnswersRhys";
import {Trends} from "@/components/live/Trends";

export default async function Page({params}:{params:Promise<{id:string}>}){
  const coach=await requireCoach();
  const {id}=await params;
  const client=await getClient(coach,id);
  if(!client)notFound();
  const [data,plan,replies]=await together(coach,()=>Promise.all([
    trendData(coach,id),asUser(coach,c=>habitsFor(c,id)),listCheckins(coach,{clientId:id,limit:12})
  ]));
  const review=replies[0] ? await checkinReview(coach,replies[0].id) : null;
  return <div className="read-trends">
    <Trends {...data} plan={plan?.body??[]} />
    <section id="answers"><h2>Check-ins</h2>
      {review && review.review.patterns.length>0 && <><p>At the last check-in</p><ul>{review.review.patterns.map(x=><li key={x}>{x}</li>)}</ul></>}
      {!replies.length && <p>No check-ins yet.</p>}
      {replies.map(r=><CheckinView key={r.id} c={r} folded />)}
    </section>
    <DailyAnswersSection coach={{userId:coach.userId,role:"coach"}} clientId={id} name={client.name}/>
    <Link className="coach-trend-link" href={`/rhys/clients/${id}#training`}>See training log</Link>
  </div>;
}
