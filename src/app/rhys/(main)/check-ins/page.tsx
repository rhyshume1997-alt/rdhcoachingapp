import Link from "next/link";
import { requireCoach } from "@/server/auth";
import { listCheckins } from "@/server/live/coach";
import { weekRecords, checkinReview, inboxIndex, reviewWeek, type InboxItem } from "@/server/live/review";
import { listSnippets } from "@/server/live/snippets";
import { ReviewList, ReviewTabs, ReviewToggle, CompareDate } from "@/components/live/ReviewControls";
import { FoodReview } from "@/components/live/FoodReview";
import {Training,Analysis} from "@/components/live/TrainingReview";
import { Habits, Metrics, Watch } from "@/components/live/ReviewWeeks";
import { Photos, withUnit } from "@/components/live/CheckinView";
import { ReplyBox } from "@/components/live/RhysForms";
import { ReplyExtras } from "@/components/live/ReplyExtras";
import { ReviewPanel } from "@/components/live/ReviewPanel";
import { answerRows } from "@/domain/coaching/review";
import { fmtDate } from "@/lib/dates";
import {OffCamera,RecordMode} from "@/components/live/RecordMode";
import {focusForReview} from "@/server/live/focus";
import {focusReview} from "@/domain/coaching/published-focus";
import {londonDate} from "@/server/env";
import "./inbox.css";

export const metadata={title:"Check-ins"};
const base="/rhys/check-ins";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const coach=await requireCoach();
  const q=await searchParams;
  const all=await inboxIndex(coach);
  // a link to one check-in opens that one, wherever it is now, or says it isn't there. Never someone else's
  const asked=typeof q.id==="string"?all.find(x=>x.id===q.id):undefined;
  const missing=typeof q.id==="string"&&!asked;
  const history=asked?asked.reviewed:q.history==="1";
  const items=all.filter(x=>x.reviewed===history && (!q.client || x.client===q.client));
  const chosen=missing?undefined:asked??items[0];
  const next=chosen?items[items.indexOf(chosen)+1]??items.find(x=>x!==chosen):undefined;
  const href=(item?:InboxItem)=>item?base+"?id="+item.id:base;
  const older=chosen?all.filter(x=>x.client===chosen.client && x.due<chosen.due && x.sent<=chosen.sent).sort((a,b)=>b.due.localeCompare(a.due)):[];
  const prior=older.find(x=>x.id===q.compare)??older[0];
  const [rows,review,w,prev,snippets,pbs,agreed]=chosen?await Promise.all([
    listCheckins(coach,{id:chosen.id,compare:prior?.id,limit:1}),
    checkinReview(coach,chosen.id),reviewWeek(coach,chosen),
    prior?reviewWeek(coach,prior):null,listSnippets(coach),weekRecords(coach,chosen),focusForReview(coach,chosen)
  ]):[[],null,null,null,[],[],null] as const;
  const c=rows[0];
  const answers=c?answerRows({questions:c.template.sections.flatMap(s=>s.questions),answers:c.answers},
    prior&&c.prevTemplate?{questions:c.prevTemplate.sections.flatMap(s=>s.questions),answers:c.prevAnswers}:null):[];
  return <div className="ci-desk">
    <header><h1 className="d-l">Check-ins</h1><nav aria-label="Check-in inbox">
      <Link href={base} aria-current={!history?"page":undefined}>Review {all.filter(x=>!x.reviewed).length}</Link>
      <Link href={base+"?history=1"} aria-current={history?"page":undefined}>History</Link>
    </nav></header>
    <RecordMode/>
    <div className="ci-layout">
      <ReviewList key={String(history)+String(q.client)} items={items} selected={chosen?.id} history={history} client={typeof q.client==="string"?q.client:undefined}/>
      {chosen&&c&&w?<article id="review" key={c.id}>
        <div className="ci-person"><div><Link href={"/rhys/clients/"+c.clientId}>{c.clientFullName}</Link>
          <small>Sent {fmtDate(c.submittedAt,"year")}{history?(c.reply!=null?", replied":", reviewed"):""}</small></div>
          {c.reply==null && <ReviewToggle id={c.id} history={history} next={href(history?chosen:next)}/>}
        </div>
        <div className="ci-context">
          {prior?<CompareDate dates={older} current={prior.id}/>:<span>First submission</span>}
          {next && <Link href={href(next)+(history?"&history=1"+(q.client?"&client="+next.client:""):"")+"#review"}>Next check-in</Link>}
        </div>
        {agreed?.last && <section className="agreed" aria-label="What you agreed">
          <h2>What you agreed</h2><p className="ci-focus">{agreed.last.body}</p>
          <p>{focusReview(agreed.last).join(" ")}</p>
        </section>}
        <ReviewTabs panels={[
          {name:"Questions",body:<>
            {prior && <div className="ci-captions"><span>This check-in</span><span>{fmtDate(prior.sent,"year")}</span></div>}
            {answers.map(a=><section key={a.id} className="ci-answer">
              <h3>{a.label}</h3>
              <div><span>{withUnit(a,a.now)}{a.change && a.change!=="same" && <small>Change {a.change} {a.unit}</small>}</span>
                {prior && <span>{withUnit(a,a.then)}</span>}</div>
            </section>)}
            {(c.photos.length>0||(prior&&c.prevPhotos.length>0)) && <OffCamera what="photos"><Photos c={prior?c:{...c,prevPhotos:[]}} when={prior?fmtDate(prior.sent,"year"):""}/></OffCamera>}
          </>},
          {name:"Training",body:<Training w={w} prev={prev}/>},
          {name:"Habits",body:<Habits w={w} prev={prev}/>},
          {name:"Food",body:<FoodReview days={w.food} previous={prev?.food}/>},
          {name:"Metrics",body:<Metrics w={w} prev={prev}/>},
          {name:"Analysis",body:<>
            <Analysis w={w} prev={prev} pbs={[...pbs]} id={c.id}/>
            <div className="off-record"><Watch w={w} prev={prev}/></div>
            {review && <ReviewPanel r={review.review} name={c.clientName} offPlan={review.offPlan}/>}

          </>}
        ]}/>
        {(c.extras||agreed?.now) && <ReplyExtras x={c.extras} focus={agreed?.now} today={londonDate()}/>}
        <ReplyBox key={c.id} checkinId={c.id} clientId={c.clientId} name={c.clientName} initial={c.reply} hasVideo={!!c.extras?.loom}
          focus={agreed?{options:agreed.options,note:w.focus?.note??null,now:agreed.now,today:londonDate()}:undefined}
          snippets={[...snippets]} inboxNext={!history&&next?href(next):undefined}
          attach={review&&c.reply==null?{thisId:c.id,charts:review.review.charts.map(({id,label,weight})=>({id,label,weight})),photoSets:review.photoSets}:undefined}/>
      </article>:missing?<section className="ci-empty"><h2>That check-in isn&apos;t here</h2><p>It may have been removed, or it isn&apos;t one of yours.</p><Link href={base}>Back to review</Link></section>:<section className="ci-empty"><h2>{history?"No history yet":"Nothing waiting"}</h2>
        <Link href={history?base:base+"?history=1"}>{history?"Back to review":"Open history"}</Link></section>}
    </div>
  </div>;
}
