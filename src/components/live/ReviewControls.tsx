"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useState,useTransition,type ReactNode} from "react";
import {readDraft,writeDraft} from "@/lib/drafts";
import {focusAction,reviewAction} from "@/server/actions/coach";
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
      }}>{name}</button>)}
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

export function FocusEditor({id,focus}:{id:string;focus:{note:string;measure:string;target:number|null}|null}){
  const [measure,setMeasure]=useState(focus?.measure??"manual");
  const [note,setNote]=useState(focus?.note??"");
  // kept in this tab until it's saved, like the reply
  useEffect(()=>{const d=readDraft<string>("note:"+id);if(typeof d==="string")setNote(d)},[id]);
  const [message,setMessage]=useState("");
  const [pending,start]=useTransition();
  return <details className="review-focus">
    <summary>{focus?"Edit your private note":"Private note for next week"}</summary>
    <form onChange={()=>setMessage("")} onSubmit={e=>{
      e.preventDefault();
      const values=new FormData(e.currentTarget);
      start(async()=>{
        const ok=await focusAction(id,String(values.get("note")??""),measure,measure==="manual"?null:Number(values.get("target"))).catch(()=>false);
        if(ok)writeDraft("note:"+id,null);
        setMessage(ok?"Saved":"Couldn’t save. Try again.");
      });
    }}>
      <label>What did you agree?
        <textarea name="note" maxLength={500} value={note} onChange={e=>{setNote(e.target.value);writeDraft("note:"+id,e.target.value===(focus?.note??"")?null:e.target.value)}} placeholder="Agree one thing to work on" required={!focus}/>
      </label>
      <label>Check against
        <select value={measure} onChange={e=>setMeasure(e.target.value)}>
          <option value="manual">Ask next time</option><option value="sessions">Workouts completed</option><option value="food">Days with food logged</option>
        </select>
      </label>
      {measure!=="manual"&&<label>Weekly target<input type="number" name="target" min={1} max={7} required defaultValue={focus?.target??undefined}/></label>}
      <small>Only you can see this note.{focus?" Clear it and save to remove it.":""}</small>
      <button className="btn btn-accent" disabled={pending}>Save note</button> <span role="status">{message}</span>
    </form>
  </details>;
}
