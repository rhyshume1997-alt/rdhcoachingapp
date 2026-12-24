import "server-only";
import {all,asUser,type Who} from "../db";

export async function activityFeed(who:Who){
  return asUser(who,c=>all<{id:string;kind:string;client:string|null;ref:string;title:string;body:string;at:string;unread:boolean}>(c,`
    select n.id,n.kind,cl.id client,split_part(n.dedupe_key,':',3) "ref",n.title,n.body,to_char(n.sent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as "at",n.read_at is null unread
    from notification n left join client cl on cl.coach_id=$1 and cl.id::text=split_part(n.dedupe_key,':',2)
    where n.user_id=$1 and n.client_id is null and n.sent_at>now()-interval '14 days'
    order by n.sent_at desc limit 100`,[who.userId]));
}
