"use client";

import {useEffect} from "react";

/** Reveal the destination of links from Today, other tabs, and browser history. */
export function RevealClientSection() {
  useEffect(()=>{
    const reveal=()=>{
      const id=location.hash.slice(1);
      // a workout older than the ones listed still opens the training log
      const target=document.getElementById(id)??(id.startsWith("session-")?document.getElementById("training"):null);
      if(!target?.closest(".cl-page,.queue-entry"))return;
      for(let el:HTMLElement|null=target;el;el=el.parentElement){
        if(el instanceof HTMLDetailsElement)el.open=true;
      }
      target.scrollIntoView({block:"start"});
    };
    reveal();
    window.addEventListener("hashchange",reveal);
    return ()=>window.removeEventListener("hashchange",reveal);
  },[]);
  return null;
}
