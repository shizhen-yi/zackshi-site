"use client";

import {useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject, type ReactNode} from "react";
import {useTranslations} from "next-intl";
import type {StarControls} from "@/world/scenes/nativeStar";
import {ContactLinks} from "./ContactLinks";
import "./meridian-instrument.css";

type Bearing = {id: string; name: string; angle: number; discovered: boolean};
interface Props {
  openRequest?: boolean;
  reviewControls?: ReactNode;
  controls: RefObject<StarControls | null>;
  nearestId: string | null;
  landmarks: Bearing[];
  onSelect(item: Bearing): void;
  onIndex?(): void;
  onOpenChange(open: boolean): void;
  archive?: ReactNode;
  about?: string;
}

function DialMark({angle}: {angle: number}) {
  return <svg viewBox="-27 -27 54 54" fill="none" stroke="currentColor" strokeWidth=".55" aria-hidden>
    <circle r="21"/><circle r="18"/><ellipse rx="25" ry="9" transform="rotate(-24)"/>
    <circle r="13" strokeDasharray=".4 1.3" strokeWidth="2.5"/><circle r="8.5"/><circle r="2.2"/>
    <path className="brass-needle" d="M20 0 0 -2.5 -6 0 0 2.5Z M0 0h20" transform={`rotate(${-angle*180/Math.PI})`}/>
  </svg>;
}

function InstrumentIcon({kind}: {kind: "external" | "back" | "close"}) {
  return <svg className="instrument-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    {kind === "external" ? <><path d="M3 13 13 3M7 3h6v6" /><path d="M13 9v4H3V3h4" opacity=".42" /></> : kind === "back" ? <path d="m12.5 3.5-9 4.5 9 4.5M4 8h9" /> : <path d="m4 4 8 8M12 4 4 12" />}
  </svg>;
}

export function MeridianInstrument({landmarks, nearestId, controls, onSelect, onOpenChange, archive, about, openRequest = false, reviewControls}: Props) {
  const t = useTranslations("world");
  const aboutT = useTranslations("about");
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restoreToggleFocus = useRef(false);
  const [open,setOpen] = useState(false);
  const [closing,setClosing] = useState(false);
  const [archiveOpen,setArchiveOpen] = useState(false);
  const [selected,setSelected] = useState(0);
  const nearest = landmarks.find(item => item.id === nearestId) ?? landmarks[0];
  const currentControls = controls.current;
  const dockOrigin = useCallback(() => {
    const rect = toggle.current?.querySelector("svg")?.getBoundingClientRect();
    return rect ? {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, diameter: rect.width} : undefined;
  }, []);
  function close(after?: () => void) {
    if (!open || closing) return;
    setClosing(true);
    controls.current?.setInstrument(false, dockOrigin());
    closeTimer.current = setTimeout(() => {
      dialog.current?.close();
      restoreToggleFocus.current = true;
      setOpen(false);
      setClosing(false);
      setArchiveOpen(false);
      onOpenChange(false);
      after?.();
    }, 700);
  }
  useLayoutEffect(() => {
    // aria-expanded controls visibility. Restore focus after React has made
    // the toggle visible; a RAF scheduled from the timer can precede that commit.
    if (!open && restoreToggleFocus.current) {
      restoreToggleFocus.current = false;
      toggle.current?.focus({preventScroll:true});
    }
  }, [open]);
  const show = useCallback(() => {
    if (!currentControls || open || closing) return;
    setSelected(landmarks.indexOf(nearest));
    currentControls.setInstrument(true, dockOrigin());
    currentControls.aimInstrument(nearest.angle);
    dialog.current?.showModal();
    setOpen(true);
    setClosing(false);
    setArchiveOpen(false);
    onOpenChange(true);
  }, [currentControls, closing, dockOrigin, landmarks, nearest, onOpenChange, open]);
  useEffect(() => {
    if (!openRequest || open || closing) return;
    const frame = requestAnimationFrame(show);
    return () => cancelAnimationFrame(frame);
  }, [open, openRequest, closing, show]);
  function aim(index: number) {
    setSelected(index);
    controls.current?.aimInstrument(landmarks[index].angle);
  }
  function travel(index: number) {
    controls.current?.strikeInstrument();
    close(() => onSelect(landmarks[index]));
  }
  useEffect(() => {
    const current = controls.current;
    return () => {clearTimeout(closeTimer.current); current?.setInstrument(false)};
  }, [controls]);

  return <>
    <button ref={toggle} type="button" className="dial-toggle" aria-label={t("meridian")} aria-expanded={open} onClick={show} data-testid="meridian-instrument">
      <DialMark angle={nearest.angle}/><span>{t("meridian")}</span>
    </button>
    <dialog ref={dialog} className={`meridian-overlay ${reviewControls ? "has-review-controls" : ""} ${archiveOpen ? "archive-open" : ""} ${closing ? "is-closing" : ""}`} aria-label={t("meridian")} onCancel={event => {event.preventDefault();if(archiveOpen){setArchiveOpen(false);requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>(".dial-index")?.focus());}else close();}}
      onKeyDown={event => {
        if(event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        aim((selected + (event.key === "ArrowRight" ? 1 : -1) + landmarks.length) % landmarks.length);
        controls.current?.strikeInstrument();
      }}>
      <div className="dial-viewport">
      <div className="dial-heading"><small>ZACK SHI</small><h2>{t("meridian")}</h2></div>
      <button className="dial-close" onClick={() => close()} aria-label={t("back")}><InstrumentIcon kind="close" /></button>
      {!archiveOpen && <button className="dial-surface" type="button" aria-label={t("turnDial")} autoFocus
        onPointerMove={event => {
          const rect=event.currentTarget.getBoundingClientRect();
          const x=(event.clientX-rect.left)/rect.width*2-1, y=1-(event.clientY-rect.top)/rect.height*2;
          controls.current?.pointInstrument(x,y);
          if(Math.hypot(x,y)<.08)return;
          const angle=Math.atan2(y,x*rect.width/rect.height);
          const scores=landmarks.map(item=>Math.cos(angle-item.angle));
          setSelected(scores.indexOf(Math.max(...scores)));
        }}
        onClick={event => {if(event.detail===0)travel(selected);else controls.current?.strikeInstrument();}} />}
      <nav className="dial-destinations" aria-label={t("works")}>{landmarks.map((item,i) =>
        <button key={item.id} type="button" data-destination={item.id} data-found={item.discovered} aria-pressed={selected===i}
          onFocus={()=>aim(i)} onPointerEnter={()=>aim(i)} onClick={()=>travel(i)}>
          <small>0{i+1}</small><span>{item.name}</span><i aria-hidden><InstrumentIcon kind="external" /></i>
        </button>)}</nav>
      {!archiveOpen && <div className="dial-readout"><span>{t("dialHint")}</span><button onClick={()=>travel(selected)}>{t("travel")}　{landmarks[selected].name} <InstrumentIcon kind="external" /></button></div>}
      {!archiveOpen && <button className="dial-index" onClick={()=>setArchiveOpen(true)}>{t("index")} <InstrumentIcon kind="external" /></button>}
      {archiveOpen && <section className="dial-archive" aria-label={t("innerArchive")}><p className="dial-archive-kicker">ZACK SHI / FIELD NOTES</p><h3>{t("innerArchive")}</h3>{archive ?? <><p>{about ?? aboutT("intro")}</p><ContactLinks /></>}<button className="dial-archive-back" onClick={()=>setArchiveOpen(false)}><InstrumentIcon kind="back" />{t("returnToDial")}</button></section>}
      </div>
      {open && reviewControls}
    </dialog>
  </>;
}
