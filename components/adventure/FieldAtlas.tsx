"use client";

import {useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent} from "react";
import {useTranslations} from "next-intl";
import {PLACES, type PlaceId} from "@/world/adventure/places";
import {advanceAtlasCircleProgress, TAU, type AtlasCircleProgress} from "@/world/adventure/atlas-progress";
import {travelCourse, type createTrailNavigation} from "@/world/adventure/trail-navigation";
import {BasinChart} from "./BasinChart";
import {createAtlasInertia,wrapAtlasAngle as wrap} from "@/world/adventure/atlas-inertia";
import "./field-atlas.css";

export type FieldAtlasProps = {
  navigate: ReturnType<typeof createTrailNavigation>;
  initialDestination: (typeof PLACES)[number];
  x:number;
  z:number;
  heading:number;
  airborne:boolean;
  found:string[];
  travelLabel:string;
  onTravel:(id:PlaceId)=>void;
  onSecret:()=>void;
  onTick?:()=>void;
  onArchive?:()=>void;
  archiveOpen?:boolean;
  locale:string;
  disabled?:boolean;
  diagnostics?:boolean;
  children:(selected:PlaceId)=>ReactNode;
};

const placeAngle=(x:number,z:number)=>Math.atan2(z,x);
// SVG attributes are serialized once by React's server renderer and once by
// the browser. Keep generated geometry at a fixed precision so tiny libm
// differences (notably sin/cos on Safari) cannot trigger hydration warnings.
const svgNumber=(value:number)=>Math.round(value*100000)/100000;
const chartRadius=48;
const atlasScale=36/chartRadius;
const placePoint=(x:number,z:number)=>({x:svgNumber(50+x*atlasScale),y:svgNumber(50+z*atlasScale)});

const nearestAngle=(value:number)=>PLACES.reduce((best,place)=>Math.abs(wrap(placeAngle(place.x,place.z)-value))<Math.abs(wrap(placeAngle(best.x,best.z)-value))?place:best,PLACES[0]);
const angularPlaces=[...PLACES].sort((a,b)=>placeAngle(a.x,a.z)-placeAngle(b.x,b.z));

export function atlasMarkerIcon(id: PlaceId) {
  if (id === "painbomber") return <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.7"/><circle cx="10" cy="10" r="2.1"/><path d="M10 1.7v3M10 15.3v3M1.7 10h3M15.3 10h3"/></svg>;
  if (id === "zhiji") return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.8 6.1 4v8.4L10 18.2l-6.1-4V5.8z"/><path d="M6.4 7.1h7.2M6.4 10h7.2M6.4 12.9h4.2"/></svg>;
  if (id === "virtualpad") return <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.4" y="4" width="8.4" height="11.8" rx="1"/><rect x="9.2" y="4" width="8.4" height="11.8" rx="1"/><path d="M5.2 7.2h2.8M12 7.2h2.8M5.2 10h2.8M12 10h2.8"/></svg>;
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.4 1.8 6.8 6.8 1.8-6.8 1.8-1.8 6.8-1.8-6.8-6.8-1.8L8.2 8.2z"/><circle cx="10" cy="10" r="1.35"/></svg>;
}

export function FieldAtlas({navigate,initialDestination,x,z,heading,airborne,found,travelLabel,onTravel,onSecret,onTick,onArchive,archiveOpen=false,locale,disabled=false,diagnostics=false,children}:FieldAtlasProps){
  const zh=locale!=="en";
  const worldName=useTranslations("world")("title");
  const initialAngle=placeAngle(initialDestination.x,initialDestination.z);
  const [angle,setAngle]=useState(initialAngle);
  const inertia=useRef(createAtlasInertia(initialAngle));
  const drag=useRef<{id:number;atHub:boolean;total:number}|null>(null);
  const [inertiaRunning,setInertiaRunning]=useState(false);
  const [reducedMotion,setReducedMotion]=useState(false);
  const lastTick=useRef(-Infinity);
  const lastTickAngle=useRef(initialAngle);
  const keyboardTimer=useRef<number|undefined>(undefined);
  const [keyboardMoving,setKeyboardMoving]=useState(false);
  const [diagnosticEvents,setDiagnosticEvents]=useState<string[]>([]);
  const active=useMemo(()=>nearestAngle(angle),[angle]);
  const selected=active.id;
  // Dragging updates the needle every frame. Rebuild the list only on selection.
  const panel=useMemo(()=>children(selected),[children,selected]);
  const {distance,trail}=useMemo(()=>{
    const course=travelCourse({x,z},active,airborne?[]:navigate({x,z},active));
    const trail=course.via?.map(([px,pz])=>{
      const p=placePoint(px,pz);
      return `L${p.x} ${p.y}`;
    }).join("") ?? "";
    return {distance:course.distance,trail};
  },[navigate,x,z,active,airborne]);
  // Beyond the map, show where the actual approach meets the chart rim.
  // Clamping towards the centre would change the bearing to the station.
  const outside=Math.hypot(x,z)>chartRadius;
  let player=placePoint(x,z);
  if(outside){
    const length=Math.hypot(x-active.x,z-active.z);
    const dx=(x-active.x)/length, dz=(z-active.z)/length;
    const along=active.x*dx+active.z*dz, across=active.x*dz-active.z*dx;
    const toRim=Math.sqrt(chartRadius**2-across**2)-along;
    player=placePoint(active.x+dx*toRim,active.z+dz*toRim);
  }
  const end=placePoint(active.x,active.z);
  const route=`M${player.x} ${player.y}${trail}L${end.x} ${end.y}`;

  const position=angularPlaces.findIndex(p=>p.id===selected);
  const beaconReady=PLACES.every(p=>p.id==="beacon"||found.includes(p.id));
  const markLabel=airborne ? outside ? (zh?"图外航线":"OFF CHART") : (zh?"空中航线":"FLIGHT") : (zh?"当前标记":"SELECTED");
  const keyboardCircle=useRef<AtlasCircleProgress>({last:initialAngle,total:0});
  useEffect(()=>{const query=window.matchMedia("(prefers-reduced-motion: reduce)");const activeInertia=inertia.current;const sync=()=>{const value=query.matches;setReducedMotion(value);activeInertia.setReducedMotion(value);if(value){const target=nearestAngle(activeInertia.state.angle);activeInertia.state.angle+=wrap(placeAngle(target.x,target.z)-activeInertia.state.angle);setAngle(activeInertia.state.angle);activeInertia.cancel();setInertiaRunning(false);}};sync();query.addEventListener("change",sync);return()=>{query.removeEventListener("change",sync);activeInertia.cancel();};},[]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{if(!disabled)return;inertia.current.cancel();drag.current=null;setInertiaRunning(false);},[disabled]);
  const notifyTick=()=>{const time=typeof performance!=="undefined"?performance.now():0;if(time-lastTick.current>=70){lastTick.current=time;onTick?.();}};
  const notifyTickCrossing=(from:number,to:number)=>{const step=TAU/48;const crossed=Math.floor(to/step)-Math.floor(from/step);lastTickAngle.current=to;if(crossed!==0)notifyTick();};
  const recordPointer=(type:string,event:ReactPointerEvent<Element>)=>{if(!diagnostics)return;const target=event.target instanceof Element?event.target.tagName.toLowerCase():"unknown";const entry=`${type} ${event.pointerType||"?"} ${Math.round(event.clientX)},${Math.round(event.clientY)} ${target} a=${inertia.current.state.angle.toFixed(3)}`;setDiagnosticEvents(previous=>[...previous.slice(-5),entry]);};
  const bearing=(event:ReactPointerEvent<SVGSVGElement>)=>{
    const rect=event.currentTarget.getBoundingClientRect();
    const dx=event.clientX-rect.left-rect.width/2, dz=event.clientY-rect.top-rect.height/2;
    return Math.hypot(dx,dz)<8 ? null : Math.atan2(dz,dx);
  };
  const onPointerDown=(event:ReactPointerEvent<SVGSVGElement>)=>{
    if(disabled||drag.current)return;
    recordPointer("down",event);
    inertia.current.cancel();setInertiaRunning(false);setKeyboardMoving(false);
    event.currentTarget.setPointerCapture(event.pointerId);
    const current=bearing(event);
    drag.current={id:event.pointerId,atHub:current===null,total:0};
    if(current!==null)inertia.current.begin(current);
  };
  const onPointerMove=(event:ReactPointerEvent<SVGSVGElement>)=>{
    const state=drag.current;if(!state||state.id!==event.pointerId)return;
    const current=bearing(event);
    if(current===null)return;
    recordPointer("move",event);
    // A drag starting on the hub has no bearing until it leaves the centre.
    if(state.atHub){
      inertia.current.state.angle+=wrap(current-inertia.current.state.angle);
      inertia.current.begin(current);
      state.atHub=false;
    }else state.total+=inertia.current.move(current);
    const next=inertia.current.state.angle;setAngle(next);notifyTickCrossing(lastTickAngle.current,next);
    if(Math.abs(state.total)>=TAU-1e-6){state.total=0;onSecret();}
  };
  const onPointerUp=(event:ReactPointerEvent<SVGSVGElement>)=>{
    const state=drag.current;if(!state||state.id!==event.pointerId)return;
    recordPointer(event.type==="pointercancel"?"cancel":"up",event);
    drag.current=null;
    if(event.type==="pointercancel"||state.atHub)inertia.current.cancel();
    else inertia.current.end();
    const stopped=nearestAngle(inertia.current.state.angle);
    keyboardCircle.current={last:placeAngle(stopped.x,stopped.z),total:0};
    if(reducedMotion)setAngle(inertia.current.step(.016,keyboardCircle.current.last).angle);
    else setInertiaRunning(true);
  };
  // The RAF intentionally captures the stable controller refs for one run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>{if(!inertiaRunning)return;let frame=0,last=performance.now();const tick=(now:number)=>{const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;const snap=nearestAngle(inertia.current.state.angle);const snapAngle=placeAngle(snap.x,snap.z);const result=inertia.current.step(dt,snapAngle);setAngle(result.angle);notifyTickCrossing(lastTickAngle.current,result.angle);if(result.settled){keyboardCircle.current.last=snapAngle;setInertiaRunning(false);return;}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[inertiaRunning]);
  useEffect(()=>()=>{if(keyboardTimer.current)window.clearTimeout(keyboardTimer.current);inertia.current.cancel();},[]);
  return <div className="adv-atlas-layout">
    <section className="field-atlas" aria-label={zh?`${worldName}子午仪地图`:`${worldName} field atlas`}>
      {diagnostics&&<output hidden className="field-atlas__diagnostics" data-atlas-diagnostics={diagnosticEvents.join("|")} aria-label="Atlas pointer diagnostics">{diagnosticEvents.join("\n")}</output>}
      <div className="field-atlas__plot">
      <svg className={`field-atlas__svg${keyboardMoving?" is-keyboard":""}`} viewBox="0 0 100 100" tabIndex={0}
        role="slider" aria-disabled={disabled} aria-valuemin={0} aria-valuemax={PLACES.length-1}
        aria-valuenow={position} aria-valuetext={zh?active.label:active.en}
        aria-label={zh?"选择目的地，方向键切换，回车前往":"Choose destination, arrow keys to select, Enter to travel"}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onKeyDown={event=>{
          if(disabled||event.altKey||event.metaKey||event.ctrlKey||event.target!==event.currentTarget||!["Enter","ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key))return;
          event.preventDefault();inertia.current.cancel();setInertiaRunning(false);
          if(event.key==="Enter"){onTravel(active.id);return;}
          const step=event.key==="ArrowLeft"||event.key==="ArrowUp"?-1:1;
          const next=angularPlaces[(position+step+angularPlaces.length)%angularPlaces.length];
          const nextAngle=placeAngle(next.x,next.z);
          inertia.current.state.angle=angle+wrap(nextAngle-angle);
          setAngle(inertia.current.state.angle);notifyTick();
          setKeyboardMoving(true);window.clearTimeout(keyboardTimer.current);
          keyboardTimer.current=window.setTimeout(()=>setKeyboardMoving(false),180);
          keyboardCircle.current.last=placeAngle(active.x,active.z);
          const progress=advanceAtlasCircleProgress(keyboardCircle.current,nextAngle,step);
          keyboardCircle.current=progress;
          if(Math.abs(progress.total)>=TAU-1e-6){progress.total=0;onSecret();}
        }}>
        <g aria-hidden="true">
        <BasinChart scale={atlasScale} radius={38} clipId="meridian-survey-clip"/>
        <circle cx="50" cy="50" r="40" fill="none" pathLength="120" stroke="#e9c788" strokeWidth="1.25" strokeOpacity=".56" strokeDasharray=".13 .87"/>
        <circle cx="50" cy="50" r="39.7" fill="none" pathLength="24" stroke="#f6dbaa" strokeWidth="2" strokeDasharray=".04 .96"/>
        <g className="atlas-pointer" transform={`rotate(${svgNumber(angle*180/Math.PI+90)})`}>
          <path d="M50 8 52 15 50 14 48 15Z M50 14 50.65 50 49.35 50Z" fill="#fbdc9c"/>
          <path d="M50 8 52 15 50 14Z M50 14 50.65 50 50 50Z" fill="#b87f3b"/>
          <path d="M50 80 49.5 50 50.5 50Z" fill="#74b5ad"/>
          <circle cx="50" cy="50" r="1.6" fill="#082326" stroke="#efd49b" strokeWidth=".55"/>
        </g>
        <path d={route} clipPath="url(#meridian-survey-clip)" fill="none" stroke="#92ffe2" strokeWidth=".65" strokeDasharray="1.3 .8"/>
        <text x="50" y="14.8" className="atlas-direction">N</text><text x="86.5" y="51.4" className="atlas-direction">E</text><text x="50" y="88" className="atlas-direction">S</text><text x="13.5" y="51.4" className="atlas-direction">W</text>
        </g>
      </svg>
      {onArchive&&<button type="button" className="field-atlas__archive" onClick={onArchive} aria-expanded={archiveOpen} aria-label={zh?"打开 Zack Shi 个人档案":"Open Zack Shi archive"}><strong>ZS</strong><small>{zh?"档案":"NOTES"}</small></button>}
      <div className="field-atlas__markers">{PLACES.map(place => {
        const point = placePoint(place.x, place.z);
        // The north caption sits beside its mark. Keep it clear of
        // raised labels when the walker is south of either upper station.
        const dy=player.y-point.y;
        const flip=place.id==="beacon" ? player.x<49 :
          Math.abs(player.x-point.x)<16 && dy>=0 && dy<18;
        const isFound = place.id === "beacon" ? beaconReady : found.includes(place.id);
        return <button key={place.id} disabled={disabled} data-place={place.id}
          className={`atlas-marker ${isFound ? "is-found" : ""} ${selected === place.id ? "is-selected" : ""}`}
          style={{left: `${point.x}%`, top: `${point.y}%`}}
          aria-label={`${place.number} ${zh ? place.label : place.en}`}
          onClick={() => {
            inertia.current.cancel();
            setInertiaRunning(false);
            if (place.id !== selected) notifyTick();
            onTravel(place.id);
          }}>
          <i>{atlasMarkerIcon(place.id)}</i><span className="atlas-marker__caption" data-flip={flip||undefined}><small>{place.number}</small><b>{zh ? place.label : place.en.replace(/^THE /, "")}</b></span>
        </button>;
      })}</div>
      <svg className="atlas-position" viewBox="0 0 100 100" aria-hidden="true">
        <g className="atlas-player" transform={`translate(${player.x} ${player.y}) rotate(${svgNumber(-heading*180/Math.PI)})`}>
          <path d="M0-2.95 2.2 2.1 0 1.15-2.2 2.1Z" strokeLinejoin="round" stroke="#051d22" strokeWidth=".8" fill="#5cf5d2"/>
          <path d="M0-2.95V1.15L-2.2 2.1Z" fill="#c8ffed"/>
        </g>
      </svg>
    </div>
    <div className="field-atlas__footer">
      <div>
        <span className="field-atlas__kicker">{markLabel} / {active.number}　·　{distance} m</span>
        <strong>{zh?active.label:active.en}</strong>
        <small>{(selected==="beacon"?beaconReady:found.includes(selected))
          ?(zh?"已解锁 · 可返回":"UNLOCKED · READY TO RETURN")
          :selected==="beacon"?(zh?"等待三枚信标":"REQUIRES THREE BEACONS"):(zh?"尚未发现 · 仍可前往":"UNDISCOVERED · TRAVEL AVAILABLE")}</small>
      </div>
      <button className="field-atlas__travel" disabled={disabled} onClick={()=>onTravel(selected)}>
        {travelLabel}{atlasMarkerIcon(selected)}
      </button>
    </div>
    </section>
    {panel}
  </div>;
}
