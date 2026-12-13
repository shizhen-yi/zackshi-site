import {useEffect, useRef, useState} from "react";
import Image from "next/image";
import {profileLink,projectLink} from "@/world/adventure/project-link";
import type {AdventureControls} from "@/world/adventure/types";
import {AdventureIcon, StarwingMark} from "./AdventureIcons";
import {ProjectSample} from "./ProjectSample";
import {BeaconStoryFragment} from "./BeaconStoryFragment";
import {ShrineFrame} from "./ShrineFrame";
import "./inspection.css";

export type ArchiveInspectionProject = {
  name: string;
  type: string;
  summary: string;
  href: string;
  image?: string;
};

export type ArchiveInspectionPlace = {
  id: string;
  number: string;
  label: string;
  en: string;
};

type Props = {
  project: ArchiveInspectionProject;
  place: ArchiveInspectionPlace;
  locale: string;
  recovered: boolean;
  onSample?: AdventureControls["previewInstrument"];
  onContact: (button: HTMLButtonElement) => void;
  onClose: () => void;
  onRotate: (radians: number) => void;
  onStageFraction: (fraction: number) => void;
};

export function ShareLink({id,locale}:{id?:string;locale:string}) {
  const button=useRef<HTMLButtonElement>(null);
  const [result,setResult]=useState<{manual?:string; shortcut?:string}>();
  const zh=locale==="zh";
  const label=id?(zh?"复制作品链接":"Copy project link"):(zh?"复制名片链接":"Copy profile link");
  const copied=result&&!result.manual;
  const feedback=copied?(zh?"链接已复制":"Link copied"):result?.shortcut;
  useEffect(()=>{
    if(!result||result.manual)return;
    const timer=setTimeout(()=>setResult(undefined),2200);
    return ()=>clearTimeout(timer);
  },[result]);

  async function copy() {
    const text=new URLSearchParams(location.search).has("text");
    const url=location.origin+(id?projectLink(locale,id,text):profileLink(locale));
    try {
      await navigator.clipboard.writeText(url);
      setResult({});
    } catch {
      if(button.current?.closest("dialog[open]")&&(!id||!document.querySelector(".adv-dialog--about[open]"))){
        setResult({manual:url,shortcut:/Mac|iPhone|iPad/.test(navigator.platform)?"⌘C":"Ctrl+C"});
      }
    }
  }

  return <>
    <button type="button" ref={button} className="adv-button adv-project-link"
      onClick={copy} aria-label={label} title={label}>
      {result?.manual?<kbd>{result.shortcut}</kbd>:<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" aria-hidden="true">
        {copied ? <path d="m4 12 5 5L20 6"/> :
          <path d="M9 15l6-6m-4-2 3-3a4.25 4.25 0 0 1 6 6l-3 3m-4 4-3 3a4.25 4.25 0 0 1-6-6l3-3"/>}
      </svg>}
      {!result?.manual&&<span>{feedback??(id?(zh?"复制链接":"Copy link"):label)}</span>}
    </button>
    <span className="adv-sr-only" aria-live="polite">{feedback}</span>
    {result?.manual&&<input readOnly autoFocus value={result.manual} aria-label={id?(zh?"作品链接":"Project link"):(zh?"名片链接":"Profile link")}
      onFocus={event=>event.currentTarget.select()} onBlur={()=>setResult(undefined)}
      onKeyDown={event=>{
        if(event.key!=="Escape")return;
        event.preventDefault();event.stopPropagation();button.current?.focus();
      }}/>}
  </>;
}

export function ProjectRecord({project, place, locale, recovered, onContact, onSample}:
  Pick<Props, "project" | "place" | "locale" | "recovered" | "onContact" | "onSample">
) {
  const isZh = locale !== "en";
  return <div className="adv-inspection__record">
    <figure className="adv-relic-plate">
      <Image src={`/images/projects/${place.id}-relic.webp`}
        alt={isZh ? `${place.label}遗迹概念图` : `${place.en} relic archive illustration`}
        width={1280} height={720} sizes="(min-width: 801px) 720px, 100vw"/>
      <span>{place.number}　/　{isZh ? place.label : place.en}</span>
      <figcaption className="adv-project-head">
        <Image className="adv-project-icon adv-project-icon--hero"
          src={project.image ?? `/images/projects/${place.id}-icon.png`} alt="" width={64} height={64}/>
        <div>
          <h2 id="adv-project-heading">{project.name}</h2>
          <p className="adv-project-type">{project.type}</p>
        </div>
      </figcaption>
    </figure>
    <div className="adv-project-info">
      <p className="adv-byline"><StarwingMark/> Zack Shi <span>{isZh ? "独立设计与开发" : "Solo design & code"}</span></p>
      <p className="adv-inspection__summary">{project.summary}</p>
      <ProjectSample id={place.id} locale={locale} onSample={onSample}/>
      <div className="adv-project-actions">
        <a className="adv-button adv-button--primary" href={project.href} data-visit-project={place.id}
          target="_blank" rel="noreferrer">
          {isZh ? "查看源码" : "View source"} <AdventureIcon name="external"/>
        </a>
        <button type="button" className="adv-button" aria-haspopup="dialog" onClick={event=>onContact(event.currentTarget)}>
          {isZh ? "联系 Zack" : "Contact Zack"}
        </button>
        <ShareLink id={place.id} locale={locale}/>
      </div>
      {recovered && <BeaconStoryFragment id={place.id} locale={locale}/>}
    </div>
  </div>;
}

export function ArchiveInspection({project, place, locale, recovered, onContact, onSample, onClose, onRotate, onStageFraction}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const isZh = locale !== "en";

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const report = () => onStageFraction(Math.max(.01, Math.min(.99, stage.getBoundingClientRect().width / Math.max(1, window.innerWidth))));
    report();
    const observer = new ResizeObserver(report);
    observer.observe(stage);
    window.addEventListener("resize", report);
    return () => { observer.disconnect(); window.removeEventListener("resize", report); };
  }, [onStageFraction]);

  const pointer = useRef<{id:number;x:number}|null>(null);
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pointer.current = {id:event.pointerId, x:event.clientX};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = pointer.current;
    if (!active || active.id !== event.pointerId) return;
    const delta = event.clientX - active.x;
    active.x = event.clientX;
    if (Math.abs(delta) > .1) onRotate(delta * .012);
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointer.current?.id === event.pointerId) pointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const rotate = (direction: 1|-1) => onRotate(direction * Math.PI / 6);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowLeft") { event.preventDefault(); rotate(-1); }
    if (event.key === "ArrowRight") { event.preventDefault(); rotate(1); }
  };

  return <div className="adv-inspection" tabIndex={-1} onKeyDown={onKeyDown}>
    <div ref={stageRef} className="adv-inspection__stage" role="img" aria-label={isZh?`${place.label}实景检视，可拖动旋转`:`Live inspection of ${place.en}; drag to rotate`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}/>
    <div className="adv-inspection__rotation" role="group" aria-label={isZh?"旋转实景":"Rotate live view"}>
      <button type="button" aria-label={isZh?"向左旋转":"Rotate left"} onClick={()=>rotate(-1)}>↶</button>
      <span>{isZh?"拖动检视":"DRAG TO INSPECT"}</span>
      <button type="button" aria-label={isZh?"向右旋转":"Rotate right"} onClick={()=>rotate(1)}>↷</button>
    </div>
    <aside className="adv-inspection__casefile">
      <ShrineFrame variant="wing" vine="bl" />
      <button className="adv-close" type="button" autoFocus aria-label={isZh?"关闭作品":"Close project"} onClick={onClose}>
        <AdventureIcon name="close" />
      </button>
      <div className="adv-dialog__masthead adv-inspection__index">
        {place.number}　/　{isZh ? place.label : place.en}
      </div>
      <div className="adv-dialog__scroll">
        <ProjectRecord onSample={onSample} onContact={onContact} project={project} place={place} locale={locale} recovered={recovered}/>
      </div>
    </aside>
  </div>;
}
