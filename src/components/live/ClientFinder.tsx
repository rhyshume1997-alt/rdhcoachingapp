"use client";
import {Fragment,useState, type ReactNode} from "react";

export function ClientFinder({rows,header}:{rows:{id:string;name:string;waiting:boolean;row:ReactNode}[];header:ReactNode}) {
  const [query,setQuery]=useState("");
  const [waiting,setWaiting]=useState(false);
  const matching=rows.filter(r=>(!waiting || r.waiting) && r.name.toLowerCase().includes(query.trim().toLowerCase()));
  const count=rows.filter(r=>r.waiting).length;
  return <>
    <div className="client-find">
      <input type="search" aria-label="Find a client" value={query} placeholder="Find a client" onChange={e=>setQuery(e.target.value)} />
      <button type="button" aria-pressed={waiting} onClick={()=>setWaiting(!waiting)}>Needs reply ({count})</button>
    </div>
    <div className="coach-directory">
      {matching.length ? <>{header}{matching.map(r=><Fragment key={r.id}>{r.row}</Fragment>)}</> :
        <p role="status">No matches. <button type="button" className="lv-link" onClick={()=>{setQuery("");setWaiting(false)}}>Show all clients</button></p>}
    </div>
  </>;
}
