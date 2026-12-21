import "server-only";
import {recordEvents,recordText} from "@/domain/engagement/motivation";
import {all,asUser,one,type Who} from "../db";
import {workingSets,refs} from "./motivation";
import {noteActivity} from "./reminders";
import type {ClientWho} from "./client";

// Compare persisted working sets, never a client-supplied PR flag.
export async function celebrateSession(who:ClientWho,id:string){
  const result=await asUser(who,async c=>{
    const session=await one<{coach:string}>(c,`select cl.coach_id coach from workout_session w
      join client cl on cl.id=w.client_id where w.id=$1 and w.status='finished'
      and cl.id=$2 and cl.user_id=$3 and cl.status='active'`,[id,who.clientId,who.userId]);
    if(!session)return;
    const ids=new Set((await all<{id:string}>(c,"select id from logged_set where session_id=$1 and client_id=$2",[id,who.clientId])).map(r=>r.id));
    if(!ids.size)return;
    const records=recordEvents(await workingSets(c),await refs(who,c)).filter(e=>ids.has(e.record.setId));
    return {records,coach:session.coach};
  });
  if(!result?.records.length)return;
  const first=result.records[0]!;
  const line=`Well done on ${first.name}! ${recordText(first.record)}. ${result.records.length>1 ? result.records.length+" personal bests this session. " : ""}Keep it going.`;
  await asUser({role:"coach",userId:result.coach},async c=>{
    await c.query("select record_notification($1,'pr_congrats',$2,$3,$4,'inbox')",[who.clientId,"pr_congrats:"+id,"Automatic PR message from Rhys",line]);
  });
  await noteActivity(who,"pr",id);
}

export async function activityFeed(who:Who){
  return asUser(who,c=>all<{id:string;kind:string;client:string|null;title:string;body:string;at:string;unread:boolean}>(c,`
    select n.id,n.kind,cl.id client,n.title,n.body,to_char(n.sent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as "at",n.read_at is null unread
    from notification n left join client cl on cl.coach_id=$1 and cl.id::text=split_part(n.dedupe_key,':',2)
    where n.user_id=$1 and n.client_id is null and n.sent_at>now()-interval '14 days'
    order by n.sent_at desc limit 100`,[who.userId]));
}
