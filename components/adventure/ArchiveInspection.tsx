import {useEffect, useRef} from "react";
import Image from "next/image";
import {AdventureIcon} from "./AdventureIcons";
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
  onClose: () => void;
  onRotate: (radians: number) => void;
  onStageFraction: (fraction: number) => void;
};

export function ProjectRecord({project, place, locale, recovered}:
  Pick<Props, "project" | "place" | "locale" | "recovered">
) {
  const isZh = locale !== "en";
  return <div className="adv-inspection__record">
    <figure className="adv-relic-plate">
      <Image src={`/images/projects/${place.id}-relic.webp`}
        alt={isZh ? `${place.label}遗迹概念图` : `${place.en} relic archive illustration`}
        width={1280} height={720} unoptimized/>
      <figcaption>{place.number}　/　{isZh ? place.label : place.en}</figcaption>
    </figure>
    <div className="adv-project-info">
      <div className="adv-project-head">
        <Image className="adv-project-icon adv-project-icon--hero"
          src={project.image ?? `/images/projects/${place.id}-icon.png`} alt="" width={64} height={64} unoptimized/>
        <div>
          <h2 id="adv-project-heading">{project.name}</h2>
          <p className="adv-project-type">{project.type}</p>
        </div>
      </div>
      <p className="adv-inspection__summary">{project.summary}</p>
      <ProjectSample id={place.id} locale={locale}/>
      {recovered && <BeaconStoryFragment id={place.id} locale={locale}/>}
      <div className="adv-project-actions">
        <a className="adv-button adv-button--primary" href={project.href} data-visit-project={place.id}
          target="_blank" rel="noreferrer">
          {isZh ? "打开项目" : "OPEN PROJECT"} <AdventureIcon name="external"/>
        </a>
      </div>
    </div>
  </div>;
}

export function ArchiveInspection({project, place, locale, recovered, onClose, onRotate, onStageFraction}: Props) {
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
    if (event.key === "ArrowLeft") { event.preventDefault(); rotate(-1); }
    if (event.key === "ArrowRight") { event.preventDefault(); rotate(1); }
  };

  return <div className="adv-inspection" tabIndex={-1} onKeyDown={onKeyDown} onKeyDownCapture={event=>{if(["w","a","s","d","q","e"].includes(event.key.toLowerCase()))event.stopPropagation();}}>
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
        {isZh?`${place.label} / ${place.en} · 信标 ${place.number}`:`${place.en} / ${place.label} · BEACON ${place.number}`}
      </div>
      <div className="adv-dialog__scroll">
        <ProjectRecord project={project} place={place} locale={locale} recovered={recovered}/>
      </div>
    </aside>
  </div>;
}
