"use client";

import {useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {useTranslations} from "next-intl";
import {PLACES, type PlaceId} from "@/world/adventure/terrain";
import {advanceAtlasCircleProgress, TAU, type AtlasCircleProgress} from "@/world/adventure/atlas-progress";
import {AdventureIcon} from "./AdventureIcons";
import {BasinChart} from "./BasinChart";
import {createAtlasInertia} from "@/world/adventure/atlas-inertia";
import "./field-atlas.css";

export type FieldAtlasProps = {
  initialDestination: (typeof PLACES)[number];
  x:number;
  z:number;
  heading:number;
  found:string[];
  onTravel:(id:PlaceId)=>void;
  onSecret:()=>void;
  onTick?:()=>void;
  onArchive?:()=>void;
  archiveOpen?:boolean;
  locale:string;
  disabled?:boolean;
  diagnostics?:boolean;
};

const wrap=(value:number)=>Math.atan2(Math.sin(value),Math.cos(value));
const placeAngle=(x:number,z:number)=>Math.atan2(z,x);
// SVG attributes are serialized once by React's server renderer and once by
// the browser. Keep generated geometry at a fixed precision so tiny libm
// differences (notably sin/cos on Safari) cannot trigger hydration warnings.
const svgNumber=(value:number)=>Math.round(value*100000)/100000;
const atlasScale = 36/48;
const placePoint=(x:number,z:number)=>({x:svgNumber(50+x*atlasScale),y:svgNumber(50+z*atlasScale)});

export function FieldAtlas({initialDestination,x,z,found,onTravel,onSecret,onTick,onArchive,archiveOpen=false,locale,disabled=false,diagnostics=false}:FieldAtlasProps){
  const zh=locale!=="en";
  const worldName=useTranslations("world")("title");
  const plot=useRef<SVGSVGElement>(null);
  const initialAngle=placeAngle(initialDestination.x,initialDestination.z);
  const [angle,setAngle]=useState(initialAngle);
  const inertia=useRef(createAtlasInertia(initialAngle));
  const drag=useRef<{id:number;last:number;total:number}|null>(null);
  const pendingPointer=useRef<{id:number;x:number;y:number;suppressClick:boolean}|null>(null);
  const suppressArchiveClick=useRef(false);
  const [inertiaRunning,setInertiaRunning]=useState(false);
  const [reducedMotion,setReducedMotion]=useState(false);
  const lastTick=useRef(-Infinity);
  const lastTickAngle=useRef(initialAngle);
  const selectedRef=useRef<PlaceId>(initialDestination.id);
  const keyboardTimer=useRef<number|undefined>(undefined);
  const [keyboardMoving,setKeyboardMoving]=useState(false);
  const [diagnosticEvents,setDiagnosticEvents]=useState<string[]>([]);
  const [selected,setSelected]=useState<PlaceId>(initialDestination.id);
  const active=useMemo(()=>PLACES.find(p=>p.id===selected)??PLACES[0],[selected]);
  const angularPlaces=useMemo(()=>[...PLACES].sort((a,b)=>placeAngle(a.x,a.z)-placeAngle(b.x,b.z)),[]);
  const beaconReady=PLACES.filter(place=>place.id!=="beacon").every(place=>found.includes(place.id));
  const keyboardCircle=useRef<AtlasCircleProgress>({last:initialAngle,total:0});
  useEffect(()=>{const query=window.matchMedia("(prefers-reduced-motion: reduce)");const activeInertia=inertia.current;const sync=()=>{const value=query.matches;setReducedMotion(value);activeInertia.setReducedMotion(value);if(value){const target=PLACES.reduce((best,place)=>Math.abs(wrap(placeAngle(place.x,place.z)-activeInertia.state.angle))<Math.abs(wrap(placeAngle(best.x,best.z)-activeInertia.state.angle))?place:best,PLACES[0]);activeInertia.state.angle+=wrap(placeAngle(target.x,target.z)-activeInertia.state.angle);selectedRef.current=target.id;setSelected(target.id);setAngle(activeInertia.state.angle);activeInertia.cancel();setInertiaRunning(false);}};sync();query.addEventListener("change",sync);return()=>{query.removeEventListener("change",sync);activeInertia.cancel();};},[]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{if(!disabled)return;inertia.current.cancel();drag.current=null;pendingPointer.current=null;suppressArchiveClick.current=false;setInertiaRunning(false);},[disabled]);
  const notifyTick=()=>{const time=typeof performance!=="undefined"?performance.now():0;if(time-lastTick.current>=70){lastTick.current=time;onTick?.();}};
  const notifyTickCrossing=(from:number,to:number)=>{const step=TAU/48;const crossed=Math.floor(to/step)-Math.floor(from/step);lastTickAngle.current=to;if(crossed!==0)notifyTick();};
  const nearestAngle=(value:number)=>PLACES.reduce((best,place)=>Math.abs(wrap(placeAngle(place.x,place.z)-value))<Math.abs(wrap(placeAngle(best.x,best.z)-value))?place:best,PLACES[0]);
  const recordPointer=(type:string,event:ReactPointerEvent<Element>)=>{if(!diagnostics)return;const target=event.target instanceof Element?event.target.tagName.toLowerCase():"unknown";const entry=`${type} ${event.pointerType||"?"} ${Math.round(event.clientX)},${Math.round(event.clientY)} ${target} a=${inertia.current.state.angle.toFixed(3)}`;setDiagnosticEvents(previous=>[...previous.slice(-5),entry]);};
  const selectFromAngle=(next:number)=>{
    let winner=PLACES[0],distance=Infinity;
    for(const place of PLACES){const separation=Math.abs(wrap(placeAngle(place.x,place.z)-next));if(separation<distance){distance=separation;winner=place;}}
    if(selectedRef.current!==winner.id){selectedRef.current=winner.id;setSelected(winner.id);}
  };
  const pointerAngle=(event:{clientX:number;clientY:number})=>{
    const rect=plot.current?.getBoundingClientRect();if(!rect)return 0;
    return Math.atan2(event.clientY-(rect.top+rect.height/2),event.clientX-(rect.left+rect.width/2));
  };
  const pointerRadius=(event:{clientX:number;clientY:number})=>{const rect=plot.current?.getBoundingClientRect();if(!rect)return Infinity;return Math.hypot(event.clientX-(rect.left+rect.width/2),event.clientY-(rect.top+rect.height/2));};
  const beginPointer=(event:ReactPointerEvent<Element>,alignToPointer=false)=>{
    if(disabled||drag.current)return;
    inertia.current.cancel();setInertiaRunning(false);setKeyboardMoving(false);
    plot.current?.setPointerCapture(event.pointerId);
    const current=pointerAngle(event);
    // The center hub has no stable starting bearing. Align its first actual
    // drag sample to the pointer; do not discard a coalesced mouse movement.
    if(alignToPointer){inertia.current.state.angle+=wrap(current-inertia.current.state.angle);setAngle(inertia.current.state.angle);selectFromAngle(inertia.current.state.angle);}
    inertia.current.begin(current);drag.current={id:event.pointerId,last:current,total:0};
  };
  const onPointerDown=(event:ReactPointerEvent<SVGSVGElement>)=>{if(pendingPointer.current?.id===event.pointerId)return;beginPointer(event);};
  const onPlotPointerDownCapture=(event:ReactPointerEvent<HTMLDivElement>)=>{recordPointer("down",event);suppressArchiveClick.current=false;if(disabled||drag.current||pendingPointer.current)return;const target=event.target instanceof Element?event.target:null;const fromArchive=!!target?.closest(".field-atlas__archive");if(fromArchive||pointerRadius(event)<8){pendingPointer.current={id:event.pointerId,x:event.clientX,y:event.clientY,suppressClick:fromArchive};}};
  const onPlotPointerMoveCapture=(event:ReactPointerEvent<HTMLDivElement>)=>{recordPointer("move",event);const pending=pendingPointer.current;if(!pending||pending.id!==event.pointerId||disabled)return;if(Math.hypot(event.clientX-pending.x,event.clientY-pending.y)<5||pointerRadius(event)<8)return;pendingPointer.current=null;if(pending.suppressClick)suppressArchiveClick.current=true;beginPointer(event,true);};
  const onPlotPointerEndCapture=(event:ReactPointerEvent<HTMLDivElement>)=>{recordPointer(event.type==="pointercancel"?"cancel":"up",event);if(pendingPointer.current?.id===event.pointerId)pendingPointer.current=null;if(event.type==="pointercancel")suppressArchiveClick.current=false;};
  const onPlotClickCapture=(event:React.MouseEvent<HTMLDivElement>)=>{if(!suppressArchiveClick.current)return;event.preventDefault();event.stopPropagation();suppressArchiveClick.current=false;};
  const onPointerMove=(event:ReactPointerEvent<SVGSVGElement>)=>{
    const state=drag.current;if(disabled||!state||state.id!==event.pointerId)return;
    const current=pointerAngle(event);const delta=inertia.current.move(current);state.last=current;state.total+=delta;
    const next=inertia.current.state.angle;setAngle(next);notifyTickCrossing(lastTickAngle.current,next);selectFromAngle(next);
    if(Math.abs(state.total)>=TAU-1e-6){state.total=0;onSecret();}
  };
  const onPointerUp=(event:ReactPointerEvent<SVGSVGElement>)=>{const state=drag.current;if(!state||state.id!==event.pointerId)return;if(plot.current?.hasPointerCapture(event.pointerId))plot.current.releasePointerCapture(event.pointerId);drag.current=null;if(event.type==="pointercancel"){inertia.current.cancel();setInertiaRunning(false);return;}inertia.current.end(performance.now());const stopped=nearestAngle(inertia.current.state.angle);keyboardCircle.current={last:placeAngle(stopped.x,stopped.z),total:0};if(reducedMotion){const snapped=inertia.current.step(.016,placeAngle(stopped.x,stopped.z));setAngle(snapped.angle);selectFromAngle(snapped.angle);setInertiaRunning(false);}else setInertiaRunning(true);};
  // The RAF intentionally captures the stable controller refs for one run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>{if(!inertiaRunning)return;let frame=0,last=performance.now();const tick=(now:number)=>{const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;const snap=nearestAngle(inertia.current.state.angle);const snapAngle=placeAngle(snap.x,snap.z);const result=inertia.current.step(dt,snapAngle);setAngle(result.angle);notifyTickCrossing(lastTickAngle.current,result.angle);selectFromAngle(result.angle);if(result.settled){keyboardCircle.current.last=snapAngle;setInertiaRunning(false);return;}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[inertiaRunning]);
  useEffect(()=>()=>{if(keyboardTimer.current)window.clearTimeout(keyboardTimer.current);inertia.current.cancel();},[]);
  return <section className="field-atlas" aria-label={zh?`${worldName}子午仪地图`:`${worldName} field atlas`}>
      <div className="field-atlas__header"><span className="field-atlas__kicker">{zh?"子午仪 / 04 个标记":"FIELD ATLAS / 04 MARKS"}</span><strong>{zh?"子午仪":"MERIDIAN INSTRUMENT"}</strong><span>{zh?"拖动指针选择目的地":"Drag the pointer to choose a destination"}</span></div>{diagnostics&&<output hidden className="field-atlas__diagnostics" data-atlas-diagnostics={diagnosticEvents.join("|")} aria-label="Atlas pointer diagnostics">{diagnosticEvents.join("\n")}</output>}
      <div className="field-atlas__plot" onPointerDownCapture={onPlotPointerDownCapture} onPointerMoveCapture={onPlotPointerMoveCapture} onPointerUpCapture={onPlotPointerEndCapture} onPointerCancelCapture={onPlotPointerEndCapture} onClickCapture={onPlotClickCapture}>
      <svg ref={plot} className={`field-atlas__svg${keyboardMoving?" is-keyboard":""}`} viewBox="0 0 100 100" tabIndex={0} role="slider" aria-valuemin={0} aria-valuemax={3} aria-valuenow={PLACES.findIndex(p=>p.id===selected)} aria-valuetext={zh?active.label:active.en} aria-label={zh?"选择目的地，方向键切换，回车前往":"Choose destination, arrow keys to select, Enter to travel"} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={event=>{if(disabled)return;if(event.key==="Enter"){if(event.target!==event.currentTarget)return;event.preventDefault();inertia.current.cancel();setInertiaRunning(false);onTravel(active.id);}else if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)){if(event.target!==event.currentTarget)return;event.preventDefault();inertia.current.cancel();setInertiaRunning(false);const currentPlace=PLACES.find(place=>place.id===selectedRef.current)??PLACES[0];keyboardCircle.current.last=placeAngle(currentPlace.x,currentPlace.z);const index=Math.max(0,angularPlaces.findIndex(p=>p.id===selectedRef.current));const step=event.key==="ArrowLeft"||event.key==="ArrowUp"?-1:1;const next=angularPlaces[(index+step+angularPlaces.length)%angularPlaces.length];setSelected(next.id);selectedRef.current=next.id;const nextAngle=placeAngle(next.x,next.z);const continuous=angle+wrap(nextAngle-angle);inertia.current.state.angle=continuous;setAngle(continuous);notifyTickCrossing(lastTickAngle.current,continuous);notifyTick();setKeyboardMoving(true);if(keyboardTimer.current)window.clearTimeout(keyboardTimer.current);keyboardTimer.current=window.setTimeout(()=>setKeyboardMoving(false),180);const keyboardProgress=advanceAtlasCircleProgress(keyboardCircle.current,nextAngle,step);keyboardCircle.current=keyboardProgress;if(Math.abs(keyboardProgress.total)>=TAU-1e-6){keyboardCircle.current={last:nextAngle,total:0};onSecret();}}}}>
        <g aria-hidden="true">
        <defs>
          <filter id="atlasGlow"><feGaussianBlur stdDeviation="1.2"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
          <filter id="needleShadow" x="-30%" y="-20%" width="160%" height="140%"><feDropShadow dx="0" dy="1.1" stdDeviation="1.2" floodColor="#020605" floodOpacity=".72"/></filter>
        </defs>
        <image href="/images/adventure/bronze-survey-dial.webp" x="0" y="0" width="100" height="100" className="atlas-dial-art" />
        <BasinChart scale={atlasScale} radius={36.2} clipId="meridian-survey-clip"/>
        <circle cx="50" cy="50" r="36.2" className="atlas-ring atlas-ring--inner"/>
        <g className="atlas-pointer" transform={`rotate(${svgNumber(angle*180/Math.PI+90)} 50 50)`} filter="url(#needleShadow)">
          <image href="/images/adventure/needle-jewel-overlay.webp" x="8" y="8" width="84" height="84" className="atlas-pointer__art" />
        </g>
        <circle cx={placePoint(x,z).x} cy={placePoint(x,z).y} r="1.25" className="atlas-player"/>
        <text x="50" y="13.2" className="atlas-direction">N</text><text x="87.8" y="51.4" className="atlas-direction">E</text><text x="50" y="89.4" className="atlas-direction">S</text><text x="12.2" y="51.4" className="atlas-direction">W</text>
        </g>
      </svg>
      {onArchive&&<button type="button" className="field-atlas__archive" onClick={onArchive} aria-expanded={archiveOpen} aria-label={zh?"打开 Zack Shi 个人档案":"Open Zack Shi archive"}><strong>ZS</strong><small>{zh?"档案":"NOTES"}</small></button>}
      <div className="field-atlas__markers">{PLACES.map(place => {
        const point = placePoint(place.x, place.z);
        const isFound = place.id === "beacon" ? beaconReady : found.includes(place.id);
        return <button key={place.id} disabled={disabled} data-place={place.id}
          className={`atlas-marker ${isFound ? "is-found" : ""} ${selected === place.id ? "is-selected" : ""}`}
          style={{left: `${point.x}%`, top: `${point.y}%`}}
          aria-label={`${place.number} ${zh ? place.label : place.en}`}
          onClick={() => {
            inertia.current.cancel();
            setInertiaRunning(false);
            if (place.id !== selected) {
              selectedRef.current = place.id;
              setSelected(place.id);
              notifyTick();
            }
            keyboardCircle.current = {last: placeAngle(place.x, place.z), total: 0};
            if (!disabled) onTravel(place.id);
          }}>
          <i/><span className="atlas-marker__caption"><small>{place.number}</small><b>{zh ? place.label : place.en.replace(/^THE /, "")}</b></span>
        </button>;
      })}</div>
    </div>
    <div className="field-atlas__footer"><div><span className="field-atlas__kicker">{zh?"当前标记 /":"SELECTED MARK /"} {active.number}</span><strong>{zh?active.label:active.en}</strong><small>{(active.id==="beacon"?beaconReady:found.includes(active.id))?(zh?"已解锁 · 可返回":"UNLOCKED · READY TO RETURN"):(active.id==="beacon"?(zh?"等待三枚信标":"REQUIRES THREE BEACONS"):(zh?"尚未发现 · 仍可前往":"UNDISCOVERED · TRAVEL AVAILABLE"))}</small></div><button className="field-atlas__travel" disabled={disabled} onClick={()=>{inertia.current.cancel();setInertiaRunning(false);onTravel(active.id);}}>{zh?"前往":"TRAVEL"}<AdventureIcon name="external"/></button></div>
  </section>;
}

