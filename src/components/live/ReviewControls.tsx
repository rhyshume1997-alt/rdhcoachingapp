"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useState,useTransition,type ReactNode} from "react";
import {reviewAction} from "@/server/actions/coach";
import type {InboxItem} from "@/server/live/review";
import {fmtDate} from "@/lib/dates";

export function ReviewList({items,selected,history,client}:{client?:string;items:InboxItem[];selected?:string;history:boolean}){
  const [q,search]=useState("");
  const [limit,more]=useState(40);
  const filtered=items.filter(x=>x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return <aside className="ci-index" aria-label={history?"History":"Waiting"}>
    <input type="search" aria-label="Search check-ins by client" placeholder="Find a client" value={q} onChange={e=>{search(e.target.value);more(40)}}/>
    <div className="ci-scroll">
      {filtered.slice(0,limit).map(x=><Link key={x.id} prefetch={false} aria-current={selected===x.id?"page":undefined}
        href={`/rhys/check-ins?${history?"history=1&":""}id=${x.id}${client?"&client="+x.client:""}#review`}>
        <strong>{x.name}</strong>
        <span>{fmtDate(x.sent,"year")}{history?(x.replied?", replied":", reviewed"):""}</span>
      </Link>)}
      {!filtered.length && <p>{q?"No matching check-ins":history?"Reviewed check-ins will appear here.":"No check-ins waiting."}</p>}
      {filtered.length>limit && <button onClick={()=>more(limit+40)}>Show more</button>}
    </div>
  </aside>
}

export function ReviewTabs({panels}:{panels:{name:string;body:ReactNode}[]}){
  const [index,set]=useState(0);
  return <>
    <div role="group" aria-label="Review sections" className="ci-switch">
      {panels.map(({name},i)=><button key={name} aria-pressed={index===i} aria-label={name} onClick={e=>{
        const nav=e.currentTarget.parentElement!;
        if(nav.getBoundingClientRect().top<=parseFloat(getComputedStyle(nav).top)+1)nav.parentElement?.scrollIntoView({block:"start"});
        set(i);
      }}>{name==="What to watch"?<><span className="watch-prefix">What to&nbsp;</span><span className="watch-word">watch</span></>:name}</button>)}
    </div>
    {panels.map(({name,body},i)=><section key={name} className="ci-panel" hidden={index!==i} aria-label={name}>{body}</section>)}
  </>;
}

export function CompareDate({dates,current}:{dates:InboxItem[];current:string}){
  const router=useRouter();
  const [busy,start]=useTransition();
  return <label className="ci-compare">Compare with
    <select aria-label="Compare with" value={current} disabled={busy} onChange={e=>{
      const url=new URL(location.href);
      url.searchParams.set("compare",e.target.value);
      start(()=>router.replace(url.pathname+url.search,{scroll:false}));
    }}>{dates.map(x=><option value={x.id} key={x.id}>{fmtDate(x.sent,"year")}</option>)}</select>
  </label>
}

export function ReviewToggle({id,history,next}:{id:string;history:boolean;next:string}){
  const [busy,start]=useTransition();
  const [error,fail]=useState(false);
  const router=useRouter();
  return <div>
    <button className="btn btn-accent" disabled={busy} onClick={()=>start(async()=>{
      fail(false);
      if(!await reviewAction(id,!history).catch(()=>false)){fail(true);return}
      router.replace(next);
    })}>{busy?"Saving…":history?"Reopen":"Mark reviewed"}</button>
    {error && <small role="alert">Couldn’t update. Refresh and try again.</small>}
  </div>
}
