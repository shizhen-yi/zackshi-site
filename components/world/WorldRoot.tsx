"use client";

import {useEffect, useRef, useState, type ReactNode} from "react";
import {useTranslations} from "next-intl";
import {createProgress} from "@/world/state/progress";
import {landmarks, type Landmark} from "@/world/content";
import type {StarControls} from "@/world/scenes/nativeStar";
import {ReviewControls, type ReviewFocus} from "./ReviewControls";
import {readVariants, DEFAULT_VARIANTS} from "@/world/scenes/variants";
import {ContactLinks} from "./ContactLinks";
import ArrivalRitual from "./ArrivalRitual";
import {MeridianInstrument} from "./MeridianInstrument";
import "./world.css";
import "./game-hud.css";

const studies = ["star", "ash", "metal", "directions"] as const;
type Stage = (typeof studies)[number] | "world";
type Sheet = "index" | Landmark["id"];
export interface Project {
  id: Landmark["id"];
  name: string;
  type: string;
  summary: string;
  href: string;
}

function requestedStage(): Stage {
  const value = new URLSearchParams(location.search).get("stage");
  return studies.find(stage => stage === value) ?? "world";
}

function UiIcon({kind}: {kind: "external" | "back"}) {
  return <svg className="ui-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    {kind === "external" ? <><path d="M3 13 13 3M7 3h6v6" /><path d="M13 9v4H3V3h4" opacity=".42" /></> : <path d="m12.5 3.5-9 4.5 9 4.5M4 8h9" />}
  </svg>;
}

export function WorldRoot({locale, projects, children}: {locale: string; projects: Project[]; children: ReactNode}) {
  const t = useTranslations("world");
  const game = useTranslations("world.game");
  const about = useTranslations("about");
  const host = useRef<HTMLDivElement>(null);
  const finaleContactRef = useRef<HTMLDivElement>(null);
  const finaleLayout = useRef({top: 78, bottom: 220});
  const frame = useRef<HTMLIFrameElement>(null);
  const controls = useRef<StarControls | null>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const [stage, setStage] = useState<Stage>("world");
  const [review, setReview] = useState(false);
  const [reviewFocus, setReviewFocus] = useState<ReviewFocus>("name");
  const [queryString, setQueryString] = useState("");
  const [variants, setVariants] = useState(DEFAULT_VARIANTS);
  const [textMode, setTextMode] = useState(false);
  const [finaleReady, setFinaleReady] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(false);
  // Keep the server-rendered calibration surface stable while the client
  // hydrates, instead of flashing the directory before the ritual is ready.
  const [hydrated, setHydrated] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [instrumentOpen, setInstrumentOpen] = useState(false);
  const [reviewInstrumentOpen, setReviewInstrumentOpen] = useState(false);
  const [found, setFound] = useState<string[]>([]);
  const [nearest, setNearest] = useState<string | null>("painbomber");
  const [charged, setCharged] = useState(false);
  const [phase, setPhase] = useState("loading");
  const [loadProgress, setLoadProgress] = useState(0);
  const [arrivalReady, setArrivalReady] = useState(false);
  const [arrivalVisible, setArrivalVisible] = useState(true);
  const [arrived, setArrived] = useState(false);
  const playable = enabled && !failed && !textMode;
  const inWorld = playable && stage === "world";

  useEffect(() => {
    const stageHost = host.current;
    const contact = finaleContactRef.current;
    if (!stageHost || !contact) return;
    const updateBand = () => {
      // Measure the invisible final layout before the ascent starts. offsetTop
      // excludes the reveal animation, so the camera never chases its motion.
      finaleLayout.current = {
        top: stageHost.clientHeight < 400 ? 58 : 78,
        bottom: Math.max(0, stageHost.clientHeight - (contact.offsetTop - stageHost.offsetTop)) + 24,
      };
      controls.current?.setFinaleLayout(finaleLayout.current);
    };
    updateBand();
    const observer = new ResizeObserver(updateBand);
    observer.observe(contact);
    observer.observe(stageHost);
    return () => {
      observer.disconnect();
    };
  }, [inWorld, review]);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setEnabled(!motion.matches);
      setHydrated(true);
    };
    const restore = () => {
      const query = new URLSearchParams(location.search);
      setReview(query.has("review"));
      setReviewFocus(query.get("reviewFocus") === "land" || query.get("reviewFocus") === "meridian" ? query.get("reviewFocus") as ReviewFocus : "name");
      setQueryString(query.toString());
      setVariants(readVariants(query));
      setStage(requestedStage());
      setTextMode(location.hash === "#atlas-text");
      setFailed(false);
      setSheet(null);
      setInstrumentOpen(false);
      setReviewInstrumentOpen(false);
    };
    function receive(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type !== "atlas-stage") return;
      if (event.data.status === "fatal") setFailed(true);
      else if (typeof event.data.state === "string") setPhase(event.data.state);
    }
    restore();
    update();
    window.addEventListener("message", receive);
    window.addEventListener("popstate", restore);
    motion.addEventListener("change", update);
    return () => {
      motion.removeEventListener("change", update);
      window.removeEventListener("message", receive);
      window.removeEventListener("popstate", restore);
    };
  }, []);

  useEffect(() => {
    if (!inWorld || !host.current) return;
    const element = host.current;
    const query = new URLSearchParams(location.search);
    const progress = createProgress();
    let disposed = false;
    let cleanup: (() => void) | undefined;
    let moduleLoaded=false, fontsLoaded=false, gpuReady=false, gpuProgress=0;
    const needsEntry=!(progress.introSeen()&&!query.has("replay"));
    setArrivalVisible(needsEntry);setArrived(!needsEntry);setArrivalReady(false);setLoadProgress(0);
    const updateLoading=()=>{
      if(disposed)return;
      const value=(moduleLoaded?.1:0)+(fontsLoaded?.1:0)+gpuProgress*.8;
      setLoadProgress(value);controls.current?.setLoadProgress(value);
      setArrivalReady(fontsLoaded&&gpuReady);
    };
    const fontsReady = Promise.all([
      document.fonts.load('700 12px "IBM Plex Sans"'),
      document.fonts.load('400 12px "Noto Serif SC"'),
    ]).then(() => document.fonts.ready).then(() => {
      if (!document.fonts.check('700 12px "IBM Plex Sans"')) throw new Error("IBM Plex Sans Bold did not load");
      fontsLoaded=true;updateLoading();
    });
    const moduleReady = import("@/world/scenes/nativeStar").then(module => {
      moduleLoaded=true;updateLoading();
      return module;
    });
    void Promise.all([moduleReady, fontsReady]).then(([{mountStar}]) => {
      if (disposed) return;
      const saved = query.has("review") ? new Set<string>() : new Set([...progress.found()].filter(id => landmarks.some(item => item.id === id)));
      setFound([...saved]);
      setNearest(landmarks.find(item => !saved.has(item.id))?.id ?? null);
      cleanup = mountStar(element, {
        locale, variants: readVariants(query), requireEntry:needsEntry,
        onLoadProgress:value=>{gpuProgress=value;updateLoading();},
        onReady:()=>{gpuReady=true;updateLoading();},
        finaleSeen: !query.has("review") && progress.finaleSeen(),
        onFinaleReady: () => {setFinaleReady(true); if (!query.has("review")) progress.markFinaleSeen();},
        onFinaleLeave: () => setFinaleReady(false),
        onSecret: message => setSecret(message),
        skipIntro: query.get("explore") === "1" || (progress.introSeen() && !query.has("replay")),
        debug: query.has("debug"), found: [...saved],
        landmarkNames: Object.fromEntries(projects.map(item => [item.id, item.name])),
        onRecovering: setRecovering,
        onControls: controller => { controls.current = controller;controller.setFinaleLayout(finaleLayout.current);updateLoading(); },
        onDiscover: id => {
          if (!projects.some(item => item.id === id)) return;
          if (!query.has("review")) progress.markFound(id);
          setFound(current => current.includes(id) ? current : [...current, id]);
        },
        onNearest: setNearest,
        onInspect: id => { if (projects.some(item => item.id === id)) setSheet(id); },
        onState: state => {
          if (disposed) return;
          setCharged(state === "charged");
          if(state === "land" && window.parent !== window) window.parent.postMessage({type:"adventure-prologue-complete"},location.origin);
          if (state === "land" && !query.has("review")) progress.markIntroSeen();
          setPhase(state === "loading" ? "loading" : state === "transit" ? "transition" : state === "land" ? "land" : state === "finale" ? "finale" : "name");
        },
        onFatal: () => { if (!disposed) {setRecovering(false); setFailed(true);} },
      });
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; controls.current = null; cleanup?.(); };
  }, [inWorld, locale, projects]);

  useEffect(() => {
    controls.current?.setCovered(instrumentOpen || sheet !== null);
  }, [instrumentOpen, sheet]);
  useEffect(() => {
    const dialog = sheetRef.current;
    if (sheet && dialog && !dialog.open) dialog.showModal();
    if (!sheet && dialog?.open) dialog.close();
  }, [sheet]);

  function select(next: Stage) {
    setSheet(null);
    setInstrumentOpen(false);
    if (next !== stage || failed) {
      setStage(next);
      setFailed(false);
      setPhase("loading");
    }
    const url = new URL(location.href);
    if (next === "world") url.searchParams.delete("stage");
    else url.searchParams.set("stage", next);
    history.replaceState(null, "", url);
    setQueryString(url.search);
  }

  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => setSecret(""), 4500);
    return () => clearTimeout(timer);
  }, [secret]);

  const source = stage === "directions" ? "/atlas/original-directions.html" : "/atlas/stages/" + stage + ".html?embed=1&lang=" + locale;
  const reviewControls = review && inWorld ? <ReviewControls locale={locale} currentQuery={queryString} focus={reviewFocus}
    nameVariant={variants.name} landVariant={variants.land} meridianVariant={variants.meridian}/> : null;
  // During SSR and the first hydration pass, keep the ritual mounted as a
  // disabled shell. Once the client knows the route, study/fallback/text mode
  // can unmount it and expose the static directory normally.
  const showArrival = !failed && !textMode && (!hydrated || inWorld);
  const menu = <nav className="edition-bar" aria-label={t("versions")}>
    <div data-testid="stage-switcher">{(["world", ...studies] as const).map(item =>
      <button data-stage={item} key={item} aria-pressed={stage === item} onClick={() => select(item)} disabled={!enabled}>
        {t(item === "world" ? "returnWorld" : item)}
      </button>
    )}</div>
    <a href={`/${locale === "zh" ? "en" : "zh"}?stage=${stage}`} lang={locale === "zh" ? "en" : "zh"}>{locale === "zh" ? "EN" : "中文"}</a>
  </nav>;
  const activeProject = projects.find(item => item.id === sheet);
  const showGameHud = inWorld && phase === "land" && !instrumentOpen && sheet === null;
  return <section className={`atlas ${stage !== "world" ? "is-study" : ""} ${review && inWorld ? "is-review" : ""}`} data-phase={playable ? phase : "static"}
    data-booting={!hydrated ? "true" : undefined}
    onClickCapture={event=>{if((event.target as Element).closest('button,a,summary'))controls.current?.cue("press");}}
    onPointerOver={event=>{
      const button=(event.target as Element).closest('button,a,summary');
      if(button&&!(event.relatedTarget instanceof Node&&button.contains(event.relatedTarget)))controls.current?.cue("hover");
    }}>
    <noscript dangerouslySetInnerHTML={{__html:
      '<style>.atlas[data-booting="true"] .directory,.atlas[data-booting="true"] .edition-bar{visibility:visible}.atlas[data-booting="true"] .arrival-ritual,.atlas[data-booting="true"] .boot-text-access{display:none}</style>'
    }}/>
    {!hydrated && <a className="boot-text-access" href="#atlas-text">{t("textView")}</a>}
    {showArrival && <ArrivalRitual progress={inWorld ? loadProgress : 0} ready={inWorld && arrivalReady} locale={locale} visible={arrivalVisible}
      onEnter={()=>{controls.current?.enter();if (review && reviewFocus !== "name") controls.current?.skipToLand();if (review && reviewFocus === "meridian") setReviewInstrumentOpen(true);setArrived(true);}}/>}
    {inWorld && <>
      <button className="text-access" onClick={() => setTextMode(true)}>{t("textView")}</button>
      <div ref={host} className="stage-player" data-phase={phase} data-charged={charged} data-testid="world-stage"/>
      {phase !== "loading" && arrived && <MeridianInstrument openRequest={reviewInstrumentOpen} reviewControls={reviewControls} controls={controls} nearestId={nearest}
        landmarks={projects.map((item, i) => ({...item, subtitle: item.type, angle: Math.PI / 2 - i * 2 * Math.PI / 3, discovered: found.includes(item.id)}))}
        onOpenChange={open => {setInstrumentOpen(open);if(!open)setReviewInstrumentOpen(false)}} about={about("intro")}
        onSelect={item => controls.current?.flyTo(item.id)} />}
      {phase === "name" && arrived && !instrumentOpen && <button className="skip-intro" onClick={() => controls.current?.skipToLand()}>{t("skipIntro")} <UiIcon kind="external" /></button>}
    </>}
    {showGameHud && <aside className="game-hud" aria-label={game("label")}>
      <div className="game-hud__zone">
        <span className="game-hud__eyebrow">{game("worldShort")}</span>
        <strong>{game("world")}</strong>
        <span className="game-hud__region">{game("region")}</span>
      </div>
      <div className="game-hud__objective">
        <span className="game-hud__eyebrow">{game("objective")}</span>
        <strong>{game("progress", {count: found.length, total: landmarks.length})}</strong>
        <span className="game-hud__meter" aria-hidden="true"><i style={{width: `${found.length / landmarks.length * 100}%`}} /></span>
      </div>
      <div className="game-hud__controls">
        <span className="game-hud__mouse">{game("mouseHint")}</span>
        <span className="game-hud__touch">{game("touchHint")}</span>
      </div>
      <svg className="game-hud__reticle" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="7"/><path d="M16 1v7M16 24v7M1 16h7M24 16h7"/></svg>
    </aside>}
    {playable && stage !== "world" && <iframe data-testid="native-stage" ref={frame} key={stage} className="stage-player" src={source}
      title={t(stage)} allow="autoplay; fullscreen" onError={() => setFailed(true)} />}
    <div id="atlas-text" className="directory" data-testid={!playable ? "static-world" : undefined} hidden={playable}>
      {textMode && <button className="sheet-back" onClick={() => setTextMode(false)}>{t("resumeWorld")}</button>}
      {children}
    </div>
    {inWorld && phase === "land" && found.length === 3 && !instrumentOpen && <button className="ending-trigger" onClick={() => controls.current?.startFinale()}>{t("finale.show")} <UiIcon kind="external" /></button>}
    {inWorld && <div ref={finaleContactRef} className="finale-contact" data-testid="finale-contact"
      data-visible={finaleReady && phase === "finale" && !instrumentOpen}
      aria-hidden={!(finaleReady && phase === "finale" && !instrumentOpen)}
      inert={!(finaleReady && phase === "finale" && !instrumentOpen)}>
      <p>{t("finale.note")}</p><ContactLinks />
      <button onClick={() => controls.current?.skipToLand()}>{t("finale.back")} <UiIcon kind="external" /></button>
    </div>}
    {recovering && <p role="status" className="world-secret">{t("recovery")}</p>}
    {secret && <p role="status" className="world-secret">{secret}</p>}
    {!instrumentOpen && reviewControls}
    {(!playable || stage !== "world") && menu}
    {playable && <dialog ref={sheetRef} className="field-sheet" aria-label={activeProject?.name ?? t("index")}
      onCancel={() => setSheet(null)} onClose={() => setSheet(null)} onClick={event => {if (event.target === event.currentTarget) setSheet(null);}}>
      <div className="sheet-inner">
        <button autoFocus className="sheet-back" onClick={() => setSheet(null)}><UiIcon kind="back" />{t("back")}</button>
        {activeProject ? <article className="field-entry">
          <small>{activeProject.type}</small><h2>{activeProject.name}</h2><p>{activeProject.summary}</p>
          <a href={activeProject.href} target="_blank" rel="noreferrer">GitHub <UiIcon kind="external" /></a>
        </article> : sheet === "index" ? <>{children}<a className="review-link" href={`/${locale}?review=1&replay=1`}>{t("review.open")} <UiIcon kind="external" /></a>{menu}</> : null}
      </div>
    </dialog>}
  </section>;
}
