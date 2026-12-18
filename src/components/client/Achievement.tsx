"use client";

import { useEffect, useRef, useState } from "react";
import { drawWordmark } from "./share-card";
import { ShareToLiftingLab } from "@/components/live/ShareToLiftingLab";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import "./achievement.css";

interface Story { label: string; title: string; date: string; detail?: string; numbers?: string }
const finishes = [
  ["Cypress", "#0F1210", "#F1EFE9", "#C9B38C"],
  ["Pine", "#0E1412", "#EFF3F0", "#5BB98C"],
  ["Linen", "#E5DDD2", "#14110F", "#725137"],
] as const;

async function render(story: Story, style: number, numbers: boolean) {
  const [,bg,ink,accent] = finishes[style]!;
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1920;
  const x = canvas.getContext("2d")!;
  await Promise.all([document.fonts.load("480 128px Newsreader"), document.fonts.load('500 44px "IBM Plex Sans"')]);
  x.fillStyle = bg; x.fillRect(0,0,1080,1920);
  await drawWordmark(x,84,266,172,ink);
  x.textAlign = "left";
  const line = (text: string,y: number,size: number,colour: string) => {
    x.font = '500 ' + size + 'px "IBM Plex Sans"';
    x.fillStyle = colour;
    x.fillText(text,84,y,912);
  };
  // Contours reference The Journey. Decorative curves, never a fabricated progress plot.
  x.strokeStyle = accent;
  for (let i=0;i<24;i++) {
    x.globalAlpha = .32 - i*.011;
    x.beginPath(); x.moveTo(-60,1540+i*15);
    x.bezierCurveTo(360,1470+i*22,510,1180+i*9,1160,1310+i*23);
    x.lineWidth=2; x.stroke();
  }
  x.globalAlpha=1;
  const words=story.title.split(/\s+/);
  let lines:string[]=[], size=144;
  do {
    x.font = "480 " + size + "px Newsreader, Georgia";
    lines=[];
    for (const word of words) {
      const last=lines.at(-1);
      if (last && x.measureText(last+" "+word).width<912) lines[lines.length-1]=last+" "+word;
      else lines.push(word);
    }
    if (lines.length<=3 || size<=54) break;
    size-=6;
  } while (size>0);
  const start=942-(lines.length-1)*size*.5;
  x.fillStyle=ink;
  lines.forEach((l,i)=>x.fillText(l,80,start+i*size,920));
  line(story.label.toUpperCase(),start-size-24,35,accent);
  line((numbers && story.numbers) || story.detail || "",start+(lines.length-1)*size+104,49,ink);
  line(story.date,1540,37,ink);
  line("RDH COACHING",1610,30,accent);
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b ? resolve(b) : reject(), "image/png"));
}

export function Achievement({ story, lab, pr=false }: {story: Story; lab?: string; pr?: boolean}) {
  const [open,setOpen]=useState(false);
  const {emit}=useFeedback();
  return <>
    <button type="button" className="story-trigger" aria-label={pr ? `Share your ${story.title} PR` : `Share ${story.title}`}
      onClick={e=>{e.stopPropagation();emit("selection");setOpen(true)}}>Share</button>
    {open && <Preview story={story} lab={lab} pr={pr} close={()=>setOpen(false)} />}
  </>;
}

function Preview({story,lab,pr,close}:{story:Story;lab?:string;pr:boolean;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [style,setStyle]=useState(0);
  const [numbers,setNumbers]=useState(false);
  const [error,setError]=useState("");
  const [image,setImage]=useState<{key:string;blob:Blob;url:string}>();
  const [fallback,setFallback]=useState(false);
  const key=JSON.stringify([story,style,numbers]);
  const ready=image?.key===key ? image : null;
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    let live=true, url="";
    setError("");
    const [s,i,show] = JSON.parse(key) as [Story,number,boolean];
    render(s,i,show).then(blob=>{
      if(!live)return;
      url=URL.createObjectURL(blob);
      setImage({key,blob,url});
    }).catch(()=>{if(live)setError("Couldn’t make this image. Try another colour.")});
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)};
  },[key]);
  async function share(){
    if(!ready)return;
    const file=new File([ready.blob],"rdh-story.png",{type:"image/png"});
    try {
      if(navigator.share && navigator.canShare?.({files:[file]})){
        await navigator.share({files:[file]});
        close();
      } else {setFallback(true);setError("Save the image, then select it in Instagram Stories or another app.")}
    }catch(e){if((e as Error).name!=="AbortError"){setFallback(true);setError("Sharing unavailable. Choose Save image instead.")}}
  }
  return <dialog ref={dialog} className="story-preview" aria-label={pr?"Share your PR":"Share achievement"}
    onCancel={close} onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}>
    <header><strong>Story preview</strong><button type="button" onClick={close}>Not now</button></header>
    {ready ? <img src={ready.url} alt={story.title+(pr?" PR":"")+", "+(numbers ? story.numbers : story.label)} /> : <div className="story-wait" aria-busy="true" />}
    <div className="story-options">{finishes.map(([title],i)=><button type="button" key={title} aria-pressed={style===i} onClick={()=>setStyle(i)}>{title}</button>)}</div>
    {story.numbers && <label><input type="checkbox" checked={numbers} onChange={e=>setNumbers(e.target.checked)} /> Include weight and reps</label>}
    <p role="status">{error || "Only the preview image is shared."}</p>
    <div className="story-actions">
      {ready && (fallback || typeof navigator.share !== "function" || !navigator.canShare?.({files:[new File([ready.blob],"rdh-story.png",{type:"image/png"})]}))
        ? <a className="btn btn-accent" href={ready.url} download="rdh-story.png">Save image</a>
        : <button type="button" className="btn btn-accent" disabled={!ready} onClick={()=>void share()}>Share</button>}
    </div>
    {lab && ready && <ShareToLiftingLab className="story-lab" blob={ready.blob} caption={numbers ? lab : "Personal record · "+story.title} fileName="rdh-story.png" />}
  </dialog>;
}
