"use client";

import {useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {useTranslations} from "next-intl";
import {PLACES, type PlaceId} from "@/world/adventure/terrain";
import {advanceAtlasCircleProgress, TAU, type AtlasCircleProgress} from "@/world/adventure/atlas-progress";
import {AdventureIcon} from "./AdventureIcons";
import {createTrailNavigation, type TrailPoint} from "@/world/adventure/trail-navigation";
import {BasinChart} from "./BasinChart";
import {createAtlasInertia} from "@/world/adventure/atlas-inertia";
import "./field-atlas.css";

export type FieldAtlasProps = {
  trails: TrailPoint[][];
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

function atlasMarkerIcon(id: PlaceId) {
  if (id === "painbomber") return <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.7"/><circle cx="10" cy="10" r="2.1"/><path d="M10 1.7v3M10 15.3v3M1.7 10h3M15.3 10h3"/></svg>;
  if (id === "zhiji") return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.8 6.1 4v8.4L10 18.2l-6.1-4V5.8z"/><path d="M6.4 7.1h7.2M6.4 10h7.2M6.4 12.9h4.2"/></svg>;
  if (id === "virtualpad") return <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.4" y="4" width="8.4" height="11.8" rx="1"/><rect x="9.2" y="4" width="8.4" height="11.8" rx="1"/><path d="M5.2 7.2h2.8M12 7.2h2.8M5.2 10h2.8M12 10h2.8"/></svg>;
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.4 1.8 6.8 6.8 1.8-6.8 1.8-1.8 6.8-1.8-6.8-6.8-1.8L8.2 8.2z"/><circle cx="10" cy="10" r="1.35"/></svg>;
}

export function FieldAtlas({trails,initialDestination,x,z,found,onTravel,onSecret,onTick,onArchive,archiveOpen=false,locale,disabled=false,diagnostics=false}:FieldAtlasProps){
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
  // Keep a bearing at the chart edge while flying outside the surveyed basin.
  const edge=Math.max(1,Math.hypot(x,z)/44);
  const player=placePoint(x/edge,z/edge);
  const navigate = useMemo(() => createTrailNavigation(trails), [trails]);
  const route = useMemo(() => navigate({x,z}, active).map(([px,pz], i) => {
    const point = placePoint(px,pz);
    return `${i?"L":"M"}${point.x} ${point.y}`;
  }).join(" "), [navigate, x, z, active]);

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
      {diagnostics&&<output hidden className="field-atlas__diagnostics" data-atlas-diagnostics={diagnosticEvents.join("|")} aria-label="Atlas pointer diagnostics">{diagnosticEvents.join("\n")}</output>}
      <div className="field-atlas__plot" onPointerDownCapture={onPlotPointerDownCapture} onPointerMoveCapture={onPlotPointerMoveCapture} onPointerUpCapture={onPlotPointerEndCapture} onPointerCancelCapture={onPlotPointerEndCapture} onClickCapture={onPlotClickCapture}>
      <svg ref={plot} className={`field-atlas__svg${keyboardMoving?" is-keyboard":""}`} viewBox="0 0 100 100" tabIndex={0} role="slider" aria-valuemin={0} aria-valuemax={3} aria-valuenow={PLACES.findIndex(p=>p.id===selected)} aria-valuetext={zh?active.label:active.en} aria-label={zh?"选择目的地，方向键切换，回车前往":"Choose destination, arrow keys to select, Enter to travel"} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={event=>{if(disabled)return;if(event.key==="Enter"){if(event.target!==event.currentTarget)return;event.preventDefault();inertia.current.cancel();setInertiaRunning(false);onTravel(active.id);}else if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)){if(event.target!==event.currentTarget)return;event.preventDefault();inertia.current.cancel();setInertiaRunning(false);const currentPlace=PLACES.find(place=>place.id===selectedRef.current)??PLACES[0];keyboardCircle.current.last=placeAngle(currentPlace.x,currentPlace.z);const index=Math.max(0,angularPlaces.findIndex(p=>p.id===selectedRef.current));const step=event.key==="ArrowLeft"||event.key==="ArrowUp"?-1:1;const next=angularPlaces[(index+step+angularPlaces.length)%angularPlaces.length];setSelected(next.id);selectedRef.current=next.id;const nextAngle=placeAngle(next.x,next.z);const continuous=angle+wrap(nextAngle-angle);inertia.current.state.angle=continuous;setAngle(continuous);notifyTickCrossing(lastTickAngle.current,continuous);notifyTick();setKeyboardMoving(true);if(keyboardTimer.current)window.clearTimeout(keyboardTimer.current);keyboardTimer.current=window.setTimeout(()=>setKeyboardMoving(false),180);const keyboardProgress=advanceAtlasCircleProgress(keyboardCircle.current,nextAngle,step);keyboardCircle.current=keyboardProgress;if(Math.abs(keyboardProgress.total)>=TAU-1e-6){keyboardCircle.current={last:nextAngle,total:0};onSecret();}}}}>
        <g aria-hidden="true">
        <defs>
          <filter id="atlasGlow"><feGaussianBlur stdDeviation="1.2"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs>
        <BasinChart scale={atlasScale} radius={36.2} clipId="meridian-survey-clip"/>
        <g className="atlas-bearings" aria-hidden="true">
          {Array.from({length: 24}, (_, index) => { const bearing=index*15*Math.PI/180, major=index%3===0; const x1=50+Math.cos(bearing)*(major?35.3:35.9), y1=50+Math.sin(bearing)*(major?35.3:35.9), x2=50+Math.cos(bearing)*36.2, y2=50+Math.sin(bearing)*36.2; return <line key={index} x1={svgNumber(x1)} y1={svgNumber(y1)} x2={svgNumber(x2)} y2={svgNumber(y2)} className={major?"atlas-bearing atlas-bearing--major":"atlas-bearing"}/>; })}
        </g>
        <g className="atlas-pointer" transform={`rotate(${svgNumber(angle*180/Math.PI+90)} 50 50)`}>
          <path d="M50 14 51.2 49 50 55 48.8 49Z" className="atlas-pointer__needle"/>
          <path d="M50 86 48.8 51 50 45 51.2 51Z" className="atlas-pointer__tail"/>
          <circle cx="50" cy="50" r="2.15" className="atlas-pointer__hub"/>
        </g>
        <path d={route} clipPath="url(#meridian-survey-clip)" fill="none" stroke="#ffe4a6" strokeWidth=".54" strokeDasharray="1.1 .72"/>
        <circle cx={player.x} cy={player.y} r="1.35" className="atlas-player"/>
        <circle cx={player.x} cy={player.y} r="3.1" className="atlas-player__halo"/>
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
          <i>{atlasMarkerIcon(place.id)}</i><span className="atlas-marker__caption"><small>{place.number}</small><b>{zh ? place.label : place.en.replace(/^THE /, "")}</b></span>
        </button>;
      })}</div>
    </div>
    <div className="field-atlas__footer"><div><span className="field-atlas__kicker">{zh?"当前标记 /":"SELECTED MARK /"} {active.number}</span><strong>{zh?active.label:active.en}</strong><small>{(active.id==="beacon"?beaconReady:found.includes(active.id))?(zh?"已解锁 · 可返回":"UNLOCKED · READY TO RETURN"):(active.id==="beacon"?(zh?"等待三枚信标":"REQUIRES THREE BEACONS"):(zh?"尚未发现 · 仍可前往":"UNDISCOVERED · TRAVEL AVAILABLE"))}</small></div><button className="field-atlas__travel" disabled={disabled} onClick={()=>{inertia.current.cancel();setInertiaRunning(false);onTravel(active.id);}}>{zh?"前往":"TRAVEL"}<AdventureIcon name="external"/></button></div>
  </section>;
}

