"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { animateField } from "./field";

export function NeuralField(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const read=()=>setPaused(media.matches || localStorage.getItem("nop.motion")==="off");
    read();
    media.addEventListener("change",read);
    return ()=>media.removeEventListener("change",read);
  },[]);
  useEffect(()=>animateField(canvas.current!,paused),[paused]);
  return <div className="field">
    <canvas aria-hidden="true" ref={canvas}/>
    <button type="button" className="motion-toggle" aria-label={paused?"Включить анимацию":"Приостановить анимацию"}
      onClick={()=>{setPaused(!paused);localStorage.setItem("nop.motion",paused?"on":"off");}}>
      {paused?<Play size={14}/>:<Pause size={14}/>}
    </button>
  </div>;
}
