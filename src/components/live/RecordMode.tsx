"use client";
import {useEffect,useLayoutEffect,useState,useSyncExternalStore,type ReactNode} from "react";
import {RECORDING_KEY} from "@/lib/theme";

/**
 * Recording view. It's one attribute on <html>, kept for this tab, so it holds through loading, a
 * reload and moving between weeks: the theme script puts it back before anything is drawn. CSS hides
 * other clients and Rhys's private notes while it's on.
 */
const EVENT="rdh:recording";
const isOn=()=>document.documentElement.dataset.recording==="1";
const watch=(f:()=>void)=>{addEventListener(EVENT,f);return()=>removeEventListener(EVENT,f)};
export function setRecording(on:boolean){
  if(on)document.documentElement.dataset.recording="1";else delete document.documentElement.dataset.recording;
  try{if(on)sessionStorage.setItem(RECORDING_KEY,"1");else sessionStorage.removeItem(RECORDING_KEY)}catch{/* it still works until a reload */}
  dispatchEvent(new Event(EVENT));
}
export const useRecording=()=>useSyncExternalStore(watch,isOn,()=>false);

export function RecordMode(){
  const on=useRecording();
  return <label className="record-mode"><input type="checkbox" checked={on} onChange={e=>setRecording(e.target.checked)}/> <b>Recording view</b> <span>{on?"Other clients and your private notes are hidden":"Hide other clients and your private notes"}</span></label>;
}

/** On every coach page. Away from a check-in the page stays hidden until recording is switched off. */
export function RecordingGuard(){
  useLayoutEffect(()=>{try{if(sessionStorage.getItem(RECORDING_KEY)==="1"&&!isOn())setRecording(true)}catch{/* off */}},[]);
  return <div className="rec-guard" role="status">
    <p>Recording view is on, so this page is hidden.</p>
    <button type="button" className="btn btn-accent" onClick={()=>setRecording(false)}>Turn it off</button>
  </div>;
}

/** Check-in photos stay off camera until Rhys asks for them. */
export function OffCamera({what,children}:{what:string;children:ReactNode}){
  const on=useRecording();
  const [show,set]=useState(false);
  useEffect(()=>{if(!on)set(false)},[on]);
  return <div className="off-camera" data-show={show||undefined}>
    <button type="button" className="btn btn-line" onClick={()=>set(true)}>Show {what} on camera</button>
    <div>{children}</div>
  </div>;
}
