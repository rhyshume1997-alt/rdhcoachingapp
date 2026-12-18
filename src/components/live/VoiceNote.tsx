"use client";
import {useRef,useState,useEffect} from "react";

export function VoicePlayer({id}:{id:string}) {
  const player=useRef<HTMLAudioElement>(null);
  const [fast,setFast]=useState(false);
  return <div style={{display:"flex",alignItems:"center",gap:8}}>
    <audio style={{width:"100%",minWidth:0}} ref={player} controls preload="none" aria-label="Voice note from Rhys" src={"/api/media/voice/"+id} />
    <button className="btn btn-line" type="button" style={{whiteSpace:"nowrap",flexShrink:0}} aria-label="Faster playback" aria-pressed={fast}
      onClick={()=>{if(player.current) player.current.playbackRate=fast?1:1.5; setFast(!fast)}}>{fast?"1.5×":"1×"}</button>
  </div>;
}

type Props={voice:Blob|null;busy:boolean;onChange:(b:Blob|null)=>void;onRecording:(b:boolean)=>void};

export function VoiceRecorder({voice,busy,onChange,onRecording}:Props) {
  const [error,setError]=useState("");
  const [url,setUrl]=useState("");
  const [phase,setPhase]=useState<"idle"|"asking"|"recording"|"saving">("idle");
  const cleanup=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>cleanup.current?.(),[]);
  useEffect(()=>{
    if(!voice)return;
    const src=URL.createObjectURL(voice);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[voice]);
  async function start(){
    let active=true;
    let stream:MediaStream|undefined;
    let timer:number|undefined;
    const release=()=>{window.clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())};
    cleanup.current=()=>{active=false;release()};
    function finish(message:string){
      release();
      if(!active)return;
      active=false;
      setPhase("idle");onRecording(false);setError(message);
    }
    setError("");setPhase("asking");onRecording(true);
    try {
      const mimeType=["audio/mp4","audio/webm","audio/ogg"].find(t=>MediaRecorder.isTypeSupported(t));
      if(!mimeType || !navigator.mediaDevices) return finish("Recording is unavailable here. You can still send a written reply.");
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!active){release();return}
      const recorder=new MediaRecorder(stream,{mimeType,audioBitsPerSecond:48000});
      const parts:Blob[]=[];
      recorder.ondataavailable=e=>parts.push(e.data);
      recorder.onerror=()=>finish("Recording stopped. Please try again.");
      recorder.onstop=()=>{
        if(!active)return;
        const blob=new Blob(parts,{type:mimeType});
        if(!blob.size || blob.size>750000)return finish("Try a shorter recording.");
        onChange(blob);finish("");
      };
      function stop(){
        if(recorder.state==="recording"){
          setPhase("saving");recorder.stop();release();
        }
      }
      stopNote.current=stop;
      recorder.start();setPhase("recording");
      timer=window.setTimeout(stop,30000);
    }catch{finish("Check microphone access or send your written reply.")}
  }
  const stopNote=useRef<()=>void>(()=>{});
  return <div style={{marginBlock:12}}>
    {voice ? <>
      {url && <audio controls aria-label="Preview voice note" style={{width:"100%"}} src={url} />}
      <button type="button" className="btn btn-line" disabled={busy} onClick={()=>{onChange(null);setUrl("")}}>Remove voice note</button>
      <p>Include the takeaway in writing so they can read it anywhere.</p>
    </> : <button type="button" className="btn btn-line" disabled={busy || phase==="asking" || phase==="saving"}
      onClick={()=>phase==="recording"?stopNote.current():void start()}>
      {{idle:"Record voice note",asking:"Waiting for microphone",recording:"Stop recording",saving:"Preparing audio"}[phase]}
    </button>}
    <div role="status">{error || (phase==="recording" ? "Recording for up to 30 seconds. What went well? What should they try next?" : "")}</div>
  </div>;
}
