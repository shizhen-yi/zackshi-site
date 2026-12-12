"use client";

import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import Image from "next/image";
import {useTranslations} from "next-intl";
import {LoadingRitual} from "./LoadingRitual";
import {useVisitEvents} from "./useVisitEvents";
import {PrologueCharge} from "./PrologueCharge";
import {FieldAtlas} from "./FieldAtlas";
import {BasinChart} from "./BasinChart";
import {prepareWordmark} from "@/world/adventure/prepare-wordmark";
import {prepareOpeningTypeface} from "@/world/adventure/intro-typeface";
import {prologueParticleCount} from "@/world/adventure/formation";
import {prepareLandscape} from "@/world/adventure/prepare-landscape";
import {ContactLinks} from "@/components/world/ContactLinks";
import {createProgress} from "@/world/state/progress";
import {visitProjectAction} from "@/world/state/visit-events";
import {PLACES, stationInRange, type PlaceId} from "@/world/adventure/terrain";
import {createTrailNavigation, type TrailPoint} from "@/world/adventure/trail-navigation";
import {nextObjective,objectiveBearing} from "@/world/adventure/navigation";
import {isQualityMode,type QualityMode} from "@/world/adventure/quality";
import type {AdventureControls, AdventureFrame, FlightStatus} from "@/world/adventure/types";
import {AdventureIcon} from "./AdventureIcons";
import {ArchiveInspection, ProjectRecord} from "./ArchiveInspection";
import {BeaconCallLog, BeaconContactStrip, BeaconFieldTransmission, BeaconRelay} from "./BeaconStoryFragment";
import {TextParallaxHero} from "./TextParallaxHero";
import {TravelerSeal} from "./TravelerSeal";
import {ShrineDivider, ShrineFrame} from "./ShrineFrame";
import {recordedSound} from "@/world/adventure/sound-assets";
import {prepareEntryAudioOutput} from "@/world/adventure/entry-audio-output";
import {preloadIntroRecordings} from "@/world/adventure/intro-recordings";
import {completeBeaconCall,inFirstSignalRange,reassembledBeaconCall,storyMission,fieldCall} from "@/world/adventure/beacon-story";
import "./adventure.css";
import "./beacon-story.css";
import "./refine.css";
import "./starwing.css";
import "./shrine-dialogs.css";

export type AdventureProject = {id: "painbomber"|"zhiji"|"virtualpad"; name:string; type:string; summary:string; href:string; image?:string};

type Props = {locale:string; projects:AdventureProject[]; trails:TrailPoint[][]; initialTextEdition:boolean; archive:ReactNode; children:ReactNode};
const productIds:PlaceId[] = ["painbomber", "zhiji", "virtualpad"];

const loadAdventureEngine = () => import("@/world/adventure/engine");
type AdventureRenderer = ReturnType<Awaited<ReturnType<typeof loadAdventureEngine>>["createAdventureRenderer"]>;

function TabletContents({closeLabel, onClose, heading, children}: {
  closeLabel: string;
  onClose: () => void;
  heading: ReactNode;
  children: ReactNode;
}) {
  return <>
    <ShrineFrame variant="tablet" vine="bl" />
    <button className="adv-close" type="button" aria-label={closeLabel} onClick={onClose}>
      <AdventureIcon name="close"/>
    </button>
    <header className="adv-dialog__masthead">{heading}</header>
    <div className="adv-dialog__scroll">{children}</div>
  </>;
}

function Compass({frame,target,locale,onOpen}:{frame:AdventureFrame;target:(typeof PLACES)[number];locale:string;onOpen:(opener:HTMLElement)=>void}) {
  const label=locale==="en"?target.en:target.label;
  const distance=Math.round(Math.hypot(target.x-frame.x,target.z-frame.z));
  const angle=objectiveBearing(frame,target,frame.heading)*180/Math.PI;
  return <button className="adv-compass" onClick={event=>onOpen(event.currentTarget)} aria-label={`${locale==="en"?"Next beacon":"下一个信标"}：${label}，${distance}m`}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" className="adv-compass__plate"/>
      <circle cx="50" cy="50" r="35" className="adv-compass__ring"/>
      <g transform={`rotate(${frame.heading*180/Math.PI} 50 50)`}><text x="50" y="21">N</text><text x="50" y="88">S</text><text x="86" y="54">E</text><text x="14" y="54">W</text></g>
      <g transform={`rotate(${angle} 50 50)`}><image href="/images/adventure/needle-jewel-overlay.webp" x="6" y="6" width="88" height="88" className="adv-compass__needle-art"/></g>
      <image href="/images/adventure/hud-bezel.webp" x="-4" y="-4" width="108" height="108" className="adv-hud-bezel"/>
    </svg>
    <small className="adv-compass__caption">{label}<b>{distance}m</b></small>
  </button>;
}

function MiniMap({frame, found, target, locale, trails}:{frame:AdventureFrame;found:string[];target:(typeof PLACES)[number];locale:string;trails:TrailPoint[][]}) {
  const scale=46/48;
  const sx=(x:number)=>50+x*scale, sy=(z:number)=>50+z*scale;
  const en=locale==="en";
  const worldName=useTranslations("world")("title");
  const routeTo = useMemo(() => createTrailNavigation(trails), [trails]);
  const route = useMemo(() => routeTo({x:frame.x, z:frame.z}, target).map(([x,z], i) =>
    `${i ? "L" : "M"}${(50+x*scale).toFixed(2)} ${(50+z*scale).toFixed(2)}`).join(" "), [routeTo, frame.x, frame.z, target, scale]);
  return <div className="adv-minimap" role="img" aria-label={en?`${worldName} map. Next beacon: ${target.en}.`:`${worldName}地图。下一个信标：${target.label}。`}>
    <svg viewBox="0 0 100 100" role="img" aria-hidden="true">
      <defs><radialGradient id="mapGlow"><stop stopColor="#e8c68f" stopOpacity=".75"/><stop offset="1" stopColor="#e8c68f" stopOpacity="0"/></radialGradient></defs>
      <circle cx="50" cy="50" r="46" className="adv-minimap__rim"/><BasinChart scale={scale} radius={45.4} clipId="minimap-survey-clip"/>
      <g clipPath="url(#minimap-survey-clip)"><path d={route} className="adv-minimap__route-bed"/><path d={route} className="adv-minimap__route"/></g><circle cx={sx(target.x)} cy={sy(target.z)} r="4" className="adv-minimap__objective"/>
      {PLACES.map(p=><circle key={p.id} cx={sx(p.x)} cy={sy(p.z)} r={p.id === "beacon" ? 2.6 : 2} className={`adv-minimap__place ${found.includes(p.id)?"is-found":""}`} />)}
      <circle cx={sx(frame.x)} cy={sy(frame.z)} r="10" fill="url(#mapGlow)"/><g transform={`translate(${sx(frame.x)} ${sy(frame.z)}) rotate(${-frame.heading*180/Math.PI})`}><path d="M-3.8 -6.5Q0 -8.5 3.8 -6.5L0 0Z" fill="#e5c78e" opacity=".48"/><circle r="1.8" className="adv-minimap__player"/></g>
      <image href="/images/adventure/hud-bezel.webp" x="-5" y="-5" width="110" height="110" className="adv-hud-bezel"/>
    </svg><span className="adv-minimap__label">{locale==="en"?"FIELD MAP / 01":"地图 / 01"}</span>
  </div>;
}

export function AdventureRoot({locale, projects, trails, initialTextEdition, archive, children}:Props) {
  const recordVisit = useVisitEvents(locale, initialTextEdition);
  const canvas = useRef<HTMLDivElement>(null); const controls = useRef<AdventureControls|null>(null); const mapDialog = useRef<HTMLDialogElement>(null); const aboutDialog = useRef<HTMLDialogElement>(null); const projectDialog = useRef<HTMLDialogElement>(null); const pauseDialog = useRef<HTMLDialogElement>(null); const motionOverride = useRef(false); const directPrologueExit = useRef(false);
  const modalOpener = useRef<HTMLElement|null>(null);
  const callLog = useRef<HTMLDetailsElement>(null);
  const fallbackHeading = useRef<HTMLHeadingElement>(null);
  const callLogRequested = useRef(false);
  const replayOpening = useRef(false);
  const enteredGate = useRef(false);
  const nameAvailable = useRef(false);
  const pendingSpaceHold = useRef(false);
  const preparedTitle = useRef<{request: ReturnType<typeof prepareWordmark>; abort: AbortController} | null>(null);
  const preparedRenderer = useRef<AdventureRenderer | null>(null);
  const warmGeneration = useRef(0);
  const qualityChoice = useRef<QualityMode>("auto");
  const entryAudio = useRef<Promise<AudioContext | null> | null>(null);
  const audioFrame = useRef<number | null>(null);
  const primeEntrySound = useCallback(() => {
    if (controls.current) { controls.current.primeAudio(); return; }
    if (audioFrame.current !== null || entryAudio.current) return;
    try { if (localStorage.getItem("zackshi.muted") === "1") return; } catch {}
    void recordedSound("cues").catch(() => {});
    void recordedSound("wind").catch(() => {});
    audioFrame.current = requestAnimationFrame(() => {
      if (!controls.current) entryAudio.current = prepareEntryAudioOutput();
      if (entryAudio.current) {
        audioFrame.current = null;
        return;
      }
      // On browsers without asynchronous routing, let the loading state
      // paint before opening the audio device.
      audioFrame.current = requestAnimationFrame(() => {
        audioFrame.current = null;
        if (controls.current) { controls.current.primeAudio(); return; }
        try {
          const context = new AudioContext();
          entryAudio.current = Promise.resolve(context);
          if (context.state === "suspended") void context.resume().catch(() => {});
        } catch { /* The visual ritual also works without an audio device. */ }
      });
    });
  }, []);
  useEffect(() => () => {
    if (audioFrame.current !== null) cancelAnimationFrame(audioFrame.current);
    audioFrame.current = null;
  }, []);
  const [worldRequested, setWorldRequested] = useState(false);
  const entryRequest = useRef<"name" | "land" | null>(null);
  const warmAdventureEngine = useCallback(() => {
    const generation = warmGeneration.current;
    void loadAdventureEngine().then(({createAdventureRenderer}) => {
      if (generation !== warmGeneration.current || document.hidden || entryRequest.current ||
          controls.current || preparedRenderer.current) return;
      // Keep the warm canvas detached. World assets, audio and rendering start
      // only when the player chooses an entry.
      preparedRenderer.current = createAdventureRenderer();
    }).catch(() => {});
  }, []);
  const releaseWarmRenderer=useCallback(()=>{
    warmGeneration.current++;
    preparedRenderer.current?.forceContextLoss();
    preparedRenderer.current?.dispose();
    preparedRenderer.current=null;
  },[]);
  const focusEntryCanvas = useRef(false);
  const [pendingEntry, setPendingEntry] = useState<"name" | "land" | null>(null);
  const selectEntry = useCallback((choice: "name" | "land" | null, keyboard = false) => {
    pendingSpaceHold.current = false;
    focusEntryCanvas.current = keyboard;
    if (choice) setWorldRequested(true);
    entryRequest.current = choice;
    setPendingEntry(choice);
  }, []);
  const progress = useMemo(()=>createProgress(), []);
  const [found,setFound] = useState<string[]>([]); const [transmission,setTransmission]=useState<Exclude<PlaceId,"beacon">|null>(null); const [returning,setReturning]=useState(false); const [hydrated,setHydrated]=useState(false); const [reduced,setReduced]=useState(initialTextEdition); const [landing,setLanding]=useState(false);
  const [mode,setMode] = useState<"title"|"prologue"|"explore"|"transition"|"finale"|"text">(initialTextEdition ? "text" : "title"); const [ready,setReady]=useState(false); const [loading,setLoading]=useState(0);
  const [openingStatus, setOpeningStatus] = useState<"loading" | "ready" | "failed">("loading");
  const openingReady = openingStatus === "ready";
  const [flight,setFlight]=useState<FlightStatus>(null);
  const ride=flight==="loading"?null:flight;
  const [frame,setFrame]=useState<AdventureFrame>({x:0,z:20,heading:0,nearest:null,distance:99,moving:false,mode:"title",fps:0});
  const [openingSignal,setOpeningSignal]=useState(false);
  const openingCallCapture=useRef<"listening"|"heard"|null>(null);
  const [firstSignalHeard,setFirstSignalHeard]=useState(false);
  const [relayCount,setRelayCount]=useState(0);
  const [mapOpen,setMapOpen]=useState(false); const [aboutOpen,setAboutOpen]=useState(false); const [projectOpen,setProjectOpen]=useState<string|null>(null); const [liveInspection,setLiveInspection]=useState(false); const [inspectionFraction,setInspectionFraction]=useState(.63); const [desktopLive,setDesktopLive]=useState(false); const [secret,setSecret]=useState(""); const [errorMessage,setErrorMessage]=useState(""); const [muted,setMuted]=useState(false); const [prologuePhase,setProloguePhase]=useState("idle"); const [prologueAmount,setPrologueAmount]=useState(0); const [shortBurstMessage,setShortBurstMessage]=useState(""); const shortBurstTimer=useRef<number|undefined>(undefined); const [pauseOpen,setPauseOpen]=useState(false); const [restartConfirm,setRestartConfirm]=useState(false); const [quality,setQuality]=useState<QualityMode>("auto"); const [debug,setDebug]=useState(false); const [fullscreen,setFullscreen]=useState(false); const [debugRecording,setDebugRecording]=useState(false); const [debugRecordingPending,setDebugRecordingPending]=useState(false); const [debugRecordingHref,setDebugRecordingHref]=useState(""); const [debugRecordingType,setDebugRecordingType]=useState(""); const [debugRecordingMessage,setDebugRecordingMessage]=useState(""); const debugRecordingUrl=useRef(""); const recordingAlive=useRef(true); const recordingTailTimer=useRef<number|undefined>(undefined);
  const chooseQuality = (value: QualityMode) => {
    qualityChoice.current = value;
    setQuality(value);
    controls.current?.setQuality(value);
    try { localStorage.setItem("zackshi.quality", value); } catch { /* Session choice stays available. */ }
  };
  const isZh=locale!=="en";
  const worldName=useTranslations("world")("title");
  const worldHeading=isZh?worldName:worldName.toUpperCase();
  const t=(zh:string,en:string)=>isZh?zh:en;
  const clearShortBurst=useCallback(()=>{if(shortBurstTimer.current)window.clearTimeout(shortBurstTimer.current);shortBurstTimer.current=undefined;setShortBurstMessage("");},[]);
  const clearDebugRecording=useCallback(()=>{if(debugRecordingUrl.current){URL.revokeObjectURL(debugRecordingUrl.current);debugRecordingUrl.current="";}setDebugRecordingHref("");setDebugRecordingType("");},[]);
  const finishDebugRecording=useCallback(async()=>{if(!controls.current?.isDebugRecording()){setDebugRecording(false);return;}const engine=controls.current;const blob=await engine.stopDebugRecording();if(!recordingAlive.current||controls.current!==engine)return;setDebugRecording(false);if(!blob){setDebugRecordingMessage(isZh?"录制失败，世界仍可继续探索。":"Recording failed; the world remains playable.");return;}clearDebugRecording();const href=URL.createObjectURL(blob);debugRecordingUrl.current=href;setDebugRecordingHref(href);setDebugRecordingType(blob.type);setDebugRecordingMessage(isZh?"录制完成，下载链接已生成。":"Recording ready; download link created.");},[clearDebugRecording,isZh]);
  const startDebugRecording=useCallback(async()=>{if(debugRecordingPending||debugRecording)return;if(muted){setDebugRecordingMessage(isZh?"请先开启声音，再开始录制。":"Enable sound before recording.");return;}setDebugRecordingPending(true);setDebugRecordingMessage(isZh?"正在准备画布与世界声音……":"Preparing canvas and world audio…");try{const ok=await controls.current?.startDebugRecording();if(ok){setDebugRecording(true);setDebugRecordingMessage(isZh?"录制中：仅含画布与世界声音，不含界面字幕。":"Recording: canvas and world audio only; UI captions are excluded.");}else setDebugRecordingMessage(isZh?"当前浏览器不支持可用的画布/音频录制格式。":"No supported canvas/audio recording format is available.");}finally{setDebugRecordingPending(false);}},[debugRecording,debugRecordingPending,isZh,muted]);
  const announceShortBurst=useCallback((count:number)=>{
    const step=Math.min(4,Math.max(1,Math.floor(count)))-1;
    const zh=["名字轻轻歪了一下。","你又把我的名字弄散了。","这是你第三次弄坏我的名字。","它已经记住你总要先弄坏它。"];
    const en=["The name wobbled. Barely.","You broke my name again.","That’s the third time you’ve broken my name.","It remembers you always break it first."];
    if(shortBurstTimer.current)window.clearTimeout(shortBurstTimer.current);
    setShortBurstMessage((isZh?zh:en)[step]);
    shortBurstTimer.current=window.setTimeout(()=>{shortBurstTimer.current=undefined;setShortBurstMessage("");},2000);
  },[isZh]);
  const canInteract=stationInRange(frame.nearest,frame,frame.distance,8.7);
  const nearest=frame.nearest ? PLACES.find(p=>p.id===frame.nearest) : null;
  const [atlasArchive,setAtlasArchive]=useState(false);
  const archiveHeading=useRef<HTMLHeadingElement>(null);
  const scrollMapToTop = useCallback(() => {
    mapDialog.current?.scrollTo({top: 0});
    mapDialog.current?.querySelector(".adv-dialog__scroll")?.scrollTo({top: 0});
  }, []);
  const returnFromAtlasArchive=useCallback(()=>{
    setAtlasArchive(false);
    scrollMapToTop();
    mapDialog.current?.querySelector<HTMLButtonElement>(".field-atlas__archive")?.focus({preventScroll:true});
  },[scrollMapToTop]);
  const discovered=(id:string)=>id==="beacon"?productIds.every(id=>found.includes(id)):found.includes(id);
  type DialogName = "map"|"about"|"project"|"pause";
  const restoreModalFocus = useCallback(() => {
    const opener = modalOpener.current;
    modalOpener.current = null;
    const closingFocus = document.activeElement;
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      const movedOn = active !== closingFocus && active instanceof HTMLElement
        && active.isConnected && active !== document.body && active !== document.documentElement;
      if (movedOn || document.querySelector("dialog[open]")) return;
      if (opener && opener !== document.body && opener !== document.documentElement
        && opener.isConnected && !opener.hasAttribute("disabled") && opener.getClientRects().length) {
        opener.focus();
        return;
      }
      const worldCanvas = canvas.current?.querySelector("canvas");
      if (worldCanvas) {
        worldCanvas.tabIndex = 0;
        worldCanvas.focus();
        return;
      }
      document.body?.focus();
    });
  }, []);
  const openDialog=useCallback((name:DialogName,opener?:HTMLElement,projectId?:string,live=false)=>{
    if (name === "map") recordVisit("map-open");
    if (name === "about") recordVisit("about-open");
    if (name === "project" && projectId) recordVisit(visitProjectAction("open", projectId));
    if(entryRequest.current)selectEntry(null);
    const candidate=opener??(document.activeElement instanceof HTMLElement?document.activeElement:null);
    if(!candidate?.closest("dialog"))modalOpener.current=candidate;
    setMapOpen(name==="map");
    setAboutOpen(name==="about");
    setLiveInspection(name==="project"&&live);
    setProjectOpen(name==="project"?projectId??null:null);
    setPauseOpen(name==="pause");
  },[recordVisit,selectEntry]);
  const closeDialog=useCallback((name:DialogName)=>{if(name==="map"){setMapOpen(false);setAtlasArchive(false);}if(name==="about")setAboutOpen(false);if(name==="project"){setLiveInspection(false);setProjectOpen(null);}if(name==="pause"){setPauseOpen(false);setRestartConfirm(false);}},[]);
  const closeAllDialogs=useCallback((restore=false)=>{setMapOpen(false);setAboutOpen(false);setProjectOpen(null);setLiveInspection(false);setPauseOpen(false);setRestartConfirm(false);setAtlasArchive(false);if(restore)restoreModalFocus();else modalOpener.current=null;},[restoreModalFocus]);
  const openMap=useCallback((open:boolean,opener?:HTMLElement)=>{
    if (!open) { closeDialog("map"); return; }
    setWorldRequested(true);
    openDialog("map",opener);
  },[closeDialog,openDialog]); const openAbout=useCallback((open:boolean,opener?:HTMLElement)=>open?openDialog("about",opener):closeDialog("about"),[closeDialog,openDialog]);
  const openCallLog = (opener: HTMLElement) => {
    recordVisit("journal-open");
    callLogRequested.current = true;
    openMap(true, opener);
  };
  const enterLand = useCallback((keyboard = false) => {
    recordVisit("rainforest-ready");
    selectEntry(null, keyboard);
    progress.markIntroSeen();
    setReturning(true);
    setMode("explore");
    controls.current?.start();
  }, [progress, recordVisit, selectEntry]);
  const enterName = useCallback((spaceHeld = false, keyboard = false) => {
    recordVisit("opening-start");
    selectEntry(null, keyboard);
    directPrologueExit.current = false;
    clearShortBurst();
    setTransmission(null);
    openingCallCapture.current="listening";
    setPrologueAmount(0);
    setProloguePhase("idle");
    setMode("prologue");
    controls.current?.startPrologue(spaceHeld);
  }, [clearShortBurst, recordVisit, selectEntry]);
  const start = useCallback((keyboard = false) => {
    primeEntrySound();
    setLanding(false);
    if (ready) enterLand(keyboard);
    else selectEntry("land", keyboard);
  }, [ready, enterLand, primeEntrySound, selectEntry]);
  const showPrologue = useCallback((keyboard = false) => {
    if (openingStatus === "failed") {
      const retry = new URL(location.href);
      retry.searchParams.set("replay","1");
      location.assign(retry);
      return;
    }
    primeEntrySound();
    replayOpening.current = true;
    setLanding(false);
    if (nameAvailable.current) enterName(false, keyboard);
    else selectEntry("name", keyboard);
  }, [enterName, openingStatus, primeEntrySound, selectEntry]);
  const setSoundPreference = useCallback((value: boolean) => {
    setMuted(value);
    try {
      localStorage.setItem("zackshi.muted",value?"1":"0");
      localStorage.setItem("atlas-muted",value?"1":"0");
    } catch {}
    controls.current?.setMuted(value);
  },[]);
  const openThroughGate = useCallback((silent: boolean) => {
    if (!nameAvailable.current || enteredGate.current) return;
    enteredGate.current=true;
    recordVisit(silent ? "enter-muted" : "enter-sound");
    setSoundPreference(silent);
    // The gate choices disappear after activation. Move focus out of the
    // departing ritual so the first Space or Tab reaches the live prologue.
    showPrologue(true);
  },[recordVisit,setSoundPreference,showPrologue]);
  const closePrologue = useCallback(() => {
    recordVisit("skip-opening");
    directPrologueExit.current = true;
    setLanding(false);
    clearShortBurst();
    if (ready) controls.current?.skipPrologue();
    else selectEntry("land");
  }, [ready, clearShortBurst, recordVisit, selectEntry]);
  useEffect(() => {
    if (!hydrated || reduced || worldRequested) return;
    const prepareTitle = () => {
      if (document.hidden || controls.current || entryRequest.current || preparedTitle.current ||
          (progress.introSeen() && !replayOpening.current) ||
          !matchMedia("(min-width: 700px) and (pointer: fine)").matches) return;
      const abort = new AbortController();
      preparedTitle.current = {abort, request: prepareWordmark(prologueParticleCount(false), abort.signal)};
    };
    let cancelPreparation: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      // The painted title gets a frame before its background preparation.
      if (typeof window.requestIdleCallback === "function") {
        const idle = window.requestIdleCallback(prepareTitle, {timeout: 400});
        cancelPreparation = () => window.cancelIdleCallback(idle);
      } else {
        const next = requestAnimationFrame(prepareTitle);
        cancelPreparation = () => cancelAnimationFrame(next);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelPreparation?.();
      preparedTitle.current?.abort.abort();
      preparedTitle.current = null;
      releaseWarmRenderer();
    };
  }, [hydrated, progress, reduced, releaseWarmRenderer, worldRequested]);
  useEffect(()=>{
    if(!canvas.current)return;
    let disposed=false;
    if(!hydrated||reduced||!worldRequested)return;
    const startup = new AbortController();
    // Start the title's small font request while the engine is still loading.
    const openingTypeface = prepareOpeningTypeface(startup.signal);
    // Report completed startup work while the scene engine is still downloading.
    // Engine progress takes over from 12 percent once the renderer is mounted.
    const reportStartup = (fraction: number) => {
      if (!disposed) setLoading(previous => Math.max(previous, fraction));
    };
    void openingTypeface.then(() => reportStartup(.05), () => {});
    let launchFrame = requestAnimationFrame(() => {
      launchFrame = requestAnimationFrame(launch);
    });
    function launch() {
      if (disposed || !canvas.current) return;
      const failToText = (message: string) => {
        if(disposed)return;
        selectEntry(null);
        nameAvailable.current=false;
        setOpeningStatus("failed");
        clearShortBurst();
        setErrorMessage(message);
        closeAllDialogs();
        setMode("text");
        setReduced(true);
        setReady(false);
        setLoading(0);
      };
      const compact = window.matchMedia("(pointer: coarse)").matches || canvas.current.clientWidth < 700;
      const title = preparedTitle.current;
      preparedTitle.current = null;
      if (title) {
        if (compact) title.abort.abort();
        else startup.signal.addEventListener("abort", () => title.abort.abort(), {once: true});
      }
      const wordmark = !compact ? title?.request ?? prepareWordmark(prologueParticleCount(false), startup.signal) : undefined;
      const landscape = prepareLandscape(compact, startup.signal);
      void landscape.then(buffers => { if (buffers) reportStartup(.10); }, () => {});
      void loadAdventureEngine().then(async ({mountAdventure}) => {
        reportStartup(.08);
        // Desktop can play the particle title while the worker builds the valley.
        const buffers = compact ? await landscape : landscape;
        if(disposed)return;
        controls.current=mountAdventure(canvas.current!,{locale,wordmark,openingTypeface,coveredTitle:true,initialQuality:qualityChoice.current,takeRenderer:()=>{
          const renderer = preparedRenderer.current;
          preparedRenderer.current = null;
          if (!renderer || !renderer.getContext().isContextLost()) return renderer ?? undefined;
          renderer.dispose();
        },takeEntryAudio:()=>{
          const context = entryAudio.current;
          entryAudio.current = null;
          return context;
        },onIntroPreviewExit:process.env.NODE_ENV==="development"?()=>{
          enteredGate.current = false;
          selectEntry(null);
          setMode("title");
        }:undefined,found:[...progress.found()].filter(id=>productIds.includes(id as PlaceId)),finaleSeen:progress.finaleSeen(),firstReplyReceived:progress.firstReplyReceived(),onNameReady:()=>{
          if(disposed)return;
          nameAvailable.current = true;
          setOpeningStatus("ready");
          if(entryRequest.current === "name") enterName(pendingSpaceHold.current, focusEntryCanvas.current);
        },onNameError:message=>{
          if(disposed)return;
          setOpeningStatus("failed");
          if(entryRequest.current==="name" || (entryRequest.current===null && (!progress.introSeen() || replayOpening.current))) failToText(message);
        }, onReady:()=>{
          if(disposed)return;
          setReady(true);
          // A saved journal enables Continue. Only an explicit skip or continue
          // should leave the opening before the visitor chooses to play it.
          if(entryRequest.current === "land") enterLand(focusEntryCanvas.current);
        },onFlight:setFlight,onLoading:setLoading,onFrame:(f:AdventureFrame)=>{setFrame(f);if(f.mode==="finale")setMode(current=>current==="finale"?current:"transition");},onDiscover:id=>{
          if (!productIds.includes(id) || progress.found().has(id) || !progress.markFound(id)) return;
          recordVisit(visitProjectAction("discover", id));
          setFound([...progress.found()].filter(item=>productIds.includes(item as PlaceId)));
          setTransmission(id);
        },onInteract:(id:PlaceId)=>{if(productIds.includes(id)){openDialog("project",undefined,id,true);}},onSecret:setSecret,onFatal:failToText,onFinale:()=>{recordVisit("finale-reached");progress.markFinaleSeen();setTransmission(null);setMode("finale");},onBeaconRelay:setRelayCount,onPrologue:(phase,amount)=>{setProloguePhase(phase);setPrologueAmount(amount);},onPrologueShortBurst:announceShortBurst,onSignal:source=>{
          if (source==="arch") {
            if (openingCallCapture.current==="listening") openingCallCapture.current="heard";
          } else if (progress.markFirstReply()) setFirstSignalHeard(true);
        },onPrologueComplete:()=>{
          if(controls.current?.isDebugRecording())recordingTailTimer.current=window.setTimeout(()=>{recordingTailTimer.current=undefined;void finishDebugRecording();},1200);
          clearShortBurst();
          const landed=!directPrologueExit.current;
          if (landed) recordVisit("opening-complete");
          recordVisit("rainforest-ready");
          if (progress.markIntroSeen(landed&&openingCallCapture.current==="heard")) setOpeningSignal(progress.openingCallReceived());
          openingCallCapture.current=null;
          setReturning(true);
          setLanding(landed);
          directPrologueExit.current=false;
          setMode("explore");
        }},buffers);
      }).catch(()=>{
        startup.abort();
        if(disposed)return;
        const offline = navigator.onLine === false;
        const message = locale === "zh"
          ? (offline ? "网络已断开。你可以先阅读作品，联网后再重试 3D 世界。" : "3D 世界暂时无法加载。你可以先阅读作品，也可以重试。")
          : (offline ? "You're offline. You can read the projects now and retry the 3D world when you're back online." : "The 3D world couldn't load. You can read the projects or try again.");
        failToText(message);
      });
    }
    return()=>{disposed=true;cancelAnimationFrame(launchFrame);nameAvailable.current=false;startup.abort();clearShortBurst();controls.current?.dispose();controls.current=null;
      const preparedAudio = entryAudio.current;
      entryAudio.current = null;
      if (preparedAudio) void preparedAudio.then(context => context?.close()).catch(() => {});
    };
  },[clearShortBurst,closeAllDialogs,locale,hydrated,reduced,worldRequested,progress,announceShortBurst,openDialog,finishDebugRecording,enterName,enterLand,recordVisit,selectEntry]);
  // The real Space event can arrive in the gap between the orb click and the
  // dynamic engine import. Keep only that physical hold; the engine receives
  // it as an argument once the prologue is ready. A release/blur cancels it.
  useEffect(() => {
    const targetIsNativeControl = (target: EventTarget | null) => target instanceof Element && target.closest("input,textarea,select,[contenteditable=true],iframe,a,button:not(.adv-ritual__orb),[role=button]");
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || entryRequest.current !== "name" || targetIsNativeControl(event.target)) return;
      pendingSpaceHold.current = true;
      event.preventDefault();
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" || entryRequest.current !== "name" || !pendingSpaceHold.current) return;
      pendingSpaceHold.current = false;
      event.preventDefault();
    };
    const cancel = () => { if (entryRequest.current === "name") pendingSpaceHold.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", cancel); document.removeEventListener("visibilitychange", cancel); };
  }, []);
  // The initial server render cannot read browser storage or media queries.
  // Restore client preferences once after hydration before mounting the world.
  useEffect(()=>{
    const restore=requestAnimationFrame(()=>{
      const query=new URLSearchParams(location.search);
      replayOpening.current=query.get("replay")==="1"||
        (process.env.NODE_ENV==="development"&&(query.has("intro-t")||query.has("intro-speed")));
      const resume=progress.introSeen()&&!replayOpening.current;
      try{
        setFound([...progress.found()].filter(id=>productIds.includes(id as PlaceId)));
        setReturning(resume);
        setMuted(localStorage.getItem("zackshi.muted")==="1");
        const saved=localStorage.getItem("zackshi.quality");
        if(isQualityMode(saved)){qualityChoice.current=saved;setQuality(saved);}
      }catch{}
      setDebug(query.has("debug"));
      setHydrated(true);
      const fallback=!motionOverride.current&&query.has("text");
      setReduced(fallback);
      if(fallback){
        selectEntry(null);closeAllDialogs();setReady(false);setMode("text");
      }else {
        setWorldRequested(true);
        void recordedSound("cues").catch(() => {});
        void recordedSound("wind").catch(() => {});
        void preloadIntroRecordings();
      }
    });
    return()=>cancelAnimationFrame(restore);
  },[closeAllDialogs,progress,selectEntry]);
  useEffect(() => progress.observe(newExpedition => {
    const ids = [...progress.found()].filter(id => productIds.includes(id as PlaceId));
    setFound(ids);
    setReturning(progress.introSeen() && !replayOpening.current);
    setOpeningSignal(progress.openingCallReceived());
    const replyReceived=progress.firstReplyReceived();
    setFirstSignalHeard(replyReceived);
    if (newExpedition) {
      setTransmission(null);
      openingCallCapture.current=null;
      setSecret("");
      if (mode === "explore" || mode === "finale" || mode === "transition") {
        closeAllDialogs();
        controls.current?.restart();
        setMode("explore");
      }
    }
    controls.current?.setDiscoveries(ids,progress.finaleSeen(),replyReceived);
  }), [progress, mode, closeAllDialogs]);
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{
    if(process.env.NODE_ENV==="development"&&(e.defaultPrevented||canvas.current?.hasAttribute("data-intro-preview")))return;
    const target=e.target instanceof Element?e.target:null;if(e.key==="Escape"){if(mode==="title"&&!projectOpen&&!aboutOpen&&!mapOpen){e.preventDefault();recordVisit("skip-opening");start(true);return;}if(mode==="prologue"){e.preventDefault();closePrologue();return;}if(projectOpen){e.preventDefault();closeDialog("project");return;}if(aboutOpen){e.preventDefault();closeDialog("about");return;}if(mapOpen){e.preventDefault();if(atlasArchive)returnFromAtlasArchive();else closeDialog("map");return;}if(pauseOpen){e.preventDefault();closeDialog("pause");return;}if(mode==="explore"){e.preventDefault();openDialog("pause");return;}}if(target?.closest("input,textarea,select,[contenteditable=true],iframe,a,button"))return;if(mode==="title"&&!entryRequest.current&&!projectOpen&&!aboutOpen&&!mapOpen&&!e.repeat&&(e.code==="Enter"||e.code==="Space")){
      if(openingReady){e.preventDefault();openThroughGate(muted);return;}
    }if(e.key.toLowerCase()==="m"&&mode==="explore"&&!mapOpen&&!aboutOpen&&!projectOpen&&!pauseOpen){e.preventDefault();openMap(true);}};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[mapOpen,atlasArchive,returnFromAtlasArchive,aboutOpen,projectOpen,pauseOpen,mode,openMap,openDialog,closeDialog,closePrologue,start,recordVisit,openingReady,muted,openThroughGate]);
  useEffect(()=>{const media=window.matchMedia("(min-width: 801px) and (pointer: fine)");const sync=()=>setDesktopLive(media.matches);sync();media.addEventListener("change",sync);return()=>media.removeEventListener("change",sync);},[]);
  const inspectStation=useCallback((fraction:number)=>{const id=projectOpen as Exclude<PlaceId,"beacon">|null;controls.current?.inspectStation(liveInspection&&desktopLive&&id?id:null,liveInspection&&desktopLive?fraction:undefined);},[desktopLive,liveInspection,projectOpen]);
  useEffect(()=>{if(!projectOpen||!liveInspection||!desktopLive)controls.current?.inspectStation(null);},[desktopLive,liveInspection,projectOpen]);
  useEffect(()=>{if(projectOpen&&liveInspection&&desktopLive)inspectStation(inspectionFraction);},[inspectStation,inspectionFraction,projectOpen,liveInspection,desktopLive]);
  useEffect(()=>()=>{controls.current?.inspectStation(null);},[]);
  useEffect(()=>{const sync=(dialog:HTMLDialogElement|null,open:boolean)=>{if(!dialog)return;if(open&&!dialog.open)dialog.showModal();if(!open&&dialog.open)dialog.close();};sync(mapDialog.current,mapOpen);sync(aboutDialog.current,aboutOpen);sync(projectDialog.current,!!projectOpen);},[mapOpen,aboutOpen,projectOpen]);
  useEffect(() => {
    if (!mapOpen || !atlasArchive) return;
    scrollMapToTop();
    archiveHeading.current?.focus({preventScroll: true});
  }, [mapOpen, atlasArchive, scrollMapToTop]);
  useEffect(()=>{
    if(mode==="text"&&errorMessage)fallbackHeading.current?.focus({preventScroll:true});
  },[mode,errorMessage]);
  useEffect(() => {
    const panel = callLog.current;
    if (!mapOpen || atlasArchive || !callLogRequested.current || !panel) return;
    callLogRequested.current = false;
    panel.open = true;
    panel.querySelector("summary")?.focus({preventScroll: true});
    panel.scrollIntoView({block: "nearest"});
  }, [mapOpen, atlasArchive]);
  useEffect(()=>{controls.current?.setPaused(mapOpen||aboutOpen||!!projectOpen||pauseOpen||mode==="text");},[mapOpen,aboutOpen,projectOpen,pauseOpen,mode]);
  useEffect(()=>{const sync=(dialog:HTMLDialogElement|null,open:boolean)=>{if(!dialog)return;if(open&&!dialog.open)dialog.showModal();if(!open&&dialog.open)dialog.close();};sync(pauseDialog.current,pauseOpen);},[pauseOpen]);
  const anyDialogOpen=mapOpen||aboutOpen||!!projectOpen||pauseOpen; const hadDialogOpen=useRef(false);
  useEffect(()=>{if(anyDialogOpen&&!hadDialogOpen.current&&!modalOpener.current){const active=document.activeElement;modalOpener.current=active instanceof HTMLElement&&!active.closest("dialog")?active:null;}if(hadDialogOpen.current&&!anyDialogOpen&&modalOpener.current)restoreModalFocus();hadDialogOpen.current=anyDialogOpen;},[anyDialogOpen,restoreModalFocus]);
  useEffect(() => {
    if (mode !== "explore" || anyDialogOpen || !transmission) return;
    const timer = window.setTimeout(() => setTransmission(current => current === transmission ? null : current), 9000);
    return () => window.clearTimeout(timer);
  }, [anyDialogOpen, mode, transmission]);

  useEffect(() => {
    const worldCanvas = canvas.current?.querySelector("canvas");
    if (!worldCanvas) return;
    worldCanvas.tabIndex = mode === "prologue" || mode === "explore" ? 0 : -1;
    worldCanvas.setAttribute("aria-describedby", mode === "prologue" ? "adv-name-input" : "adv-world-instructions");
    if (!focusEntryCanvas.current || worldCanvas.tabIndex < 0) return;
    focusEntryCanvas.current = false;
    const active = document.activeElement;
    if (active === document.body || active === document.documentElement || active?.closest(".adv-ritual[data-departing]")) {
      worldCanvas.focus({preventScroll: true});
    }
  }, [mode, ready]);

  useEffect(()=>{if(mode==="title"&&ready)controls.current?.showTitle();},[mode,ready]);
  useEffect(()=>{if(!secret)return;const timer=setTimeout(()=>setSecret(""),5000);return()=>clearTimeout(timer);},[secret]);
  useEffect(()=>{recordingAlive.current=true;return()=>{recordingAlive.current=false;if(shortBurstTimer.current)window.clearTimeout(shortBurstTimer.current);if(recordingTailTimer.current)window.clearTimeout(recordingTailTimer.current);if(debugRecordingUrl.current){URL.revokeObjectURL(debugRecordingUrl.current);debugRecordingUrl.current="";}};},[]);
  useEffect(()=>{const onVisibility=()=>{if(document.hidden&&debugRecording){setDebugRecording(false);setDebugRecordingMessage(isZh?"页面隐藏，录制已停止且未生成文件。":"Recording stopped when the page was hidden; no file was created.");}};document.addEventListener("visibilitychange",onVisibility);return()=>document.removeEventListener("visibilitychange",onVisibility);},[debugRecording,isZh]);
  useEffect(()=>{const sync=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener("fullscreenchange",sync);return()=>document.removeEventListener("fullscreenchange",sync);},[]);
  const toggleFullscreen=async()=>{try{if(document.fullscreenElement){if(!document.exitFullscreen)throw new Error("unsupported");await document.exitFullscreen();}else{if(!document.documentElement.requestFullscreen)throw new Error("unsupported");await document.documentElement.requestFullscreen();}}catch{setSecret(t("当前浏览器不允许全屏显示。","Fullscreen is unavailable in this browser."));}};
  const toggleMute=()=>setSoundPreference(!muted);
  const restart = useCallback(() => {
    clearShortBurst();
    progress.reset();
    progress.markIntroSeen();
    setFound([]);
    setTransmission(null);
    openingCallCapture.current=null;
    setOpeningSignal(false);
    setFirstSignalHeard(false);
    setSecret("");
    setReturning(true);
    closeAllDialogs();
    controls.current?.restart();
    setMode("explore");
  }, [clearShortBurst, closeAllDialogs, progress]);

  const project=projects.find(p=>p.id===projectOpen);
  const projectPlace=PLACES.find(p=>p.id===projectOpen);
  const travelFromMap = (id: PlaceId) => {
    if (!ready) {
      setSecret(t("大陆仍在载入，请稍候。","The land is still loading. Please wait."));
      return;
    }
    controls.current?.travel(id);
    setMode("explore");
    openMap(false);
  };
  const storyTarget=nextObjective(frame,found);
  // Keep the final recording and the way home visible at the last station.
  const inspecting=desktopLive&&found.length<3&&nearest&&canInteract&&!ride&&nearest.id!=="beacon";
  const below=ride&&PLACES.find(p=>Math.hypot(frame.x-p.x,frame.z-p.z)<15);
  const region=below?(isZh?below.label:below.en):t("翡翠星谷","Emerald Star Valley");
  const overProject=below&&projects.find(project=>project.id===below.id);
  const radio = fieldCall(locale);
  const signalLine=!found.length&&(firstSignalHeard||inFirstSignalRange(frame));
  const finaleSeen = progress.finaleSeen();
  const callStatus = finaleSeen ? t("通联已恢复", "CONTACT RESTORED")
    : storyTarget.id === "beacon" ? t("等待灯塔接通", "BEACON STANDING BY")
    : found.length || firstSignalHeard ? t("正在追踪信号", "TRACKING THE CALL")
    : t("失联呼叫", "LOST CALL");
  const joystickDown=(e:React.PointerEvent<HTMLDivElement>)=>{e.currentTarget.setPointerCapture(e.pointerId);joystickMove(e);};
  const joystickMove=(e:React.PointerEvent<HTMLDivElement>)=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const r=e.currentTarget.getBoundingClientRect();const dx=(e.clientX-(r.left+r.width/2))/(r.width*.42);const dy=(e.clientY-(r.top+r.height/2))/(r.height*.42);const m=Math.hypot(dx,dy)||1;e.currentTarget.style.setProperty("--stick-x",`${dx/m*Math.min(1,m)*30}px`);e.currentTarget.style.setProperty("--stick-y",`${dy/m*Math.min(1,m)*30}px`);controls.current?.move(Math.max(-1,Math.min(1,dx/m*Math.min(1,m))),Math.max(-1,Math.min(1,-dy/m*Math.min(1,m))));};
  const joystickUp=(e:React.PointerEvent<HTMLDivElement>)=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);e.currentTarget.style.setProperty("--stick-x","0px");e.currentTarget.style.setProperty("--stick-y","0px");controls.current?.move(0,0);};
  return <div className={`adventure-root is-${mode}${liveInspection&&desktopLive?" is-inspection-open":""}`} data-locale={locale} data-natural-landing={landing?"true":undefined} onPointerDownCapture={event=>{const target=event.target instanceof Element?event.target:null;if(target?.closest(".adv-touch__buttons button:nth-child(3)"))controls.current?.atlasTick();}} onClickCapture={event=>{
    const target=event.target instanceof Element?event.target:null;
    const link=target?.closest<HTMLAnchorElement>("a[data-visit-project],a[data-visit-text]");
    if (link?.dataset.visitProject) recordVisit(visitProjectAction("link",link.dataset.visitProject));
    if (link?.hasAttribute("data-visit-text")) recordVisit("text-edition-open");
    const control=target?.closest("button,a,[role=button],[role=radio],input[type=radio]") as HTMLButtonElement|HTMLAnchorElement|HTMLInputElement|null;if(control&&!control.hasAttribute("disabled")&&!(control instanceof HTMLInputElement&&control.disabled)&&control.getAttribute("aria-disabled")!=="true"&&!target?.closest(".adv-touch__buttons button:nth-child(3),.adv-ritual__gate"))controls.current?.atlasTick(control.closest(".adv-ritual") ? "entry" : undefined);}}>
    <div className="adventure-canvas" ref={canvas} role="group" aria-label={t("三维世界","Three-dimensional world")} aria-describedby="adv-world-instructions" aria-hidden={mode!=="prologue"&&mode!=="explore"}/><p id="adv-world-instructions" className="adv-sr-only" hidden={mode==="text"}>{t("三维世界：使用 W A S D 移动，Shift 奔跑，空格跳跃，Q 扫描，E 交互，M 打开地图。移动鼠标照亮地形，按住拖动环顾。","Three-dimensional world: use W A S D to move, Shift to run, Space jump, Q scan, E interact, and M open the map. Move the pointer to illuminate the terrain; hold and drag to look around.")}{desktopLive&&t("按 F 召唤星翎或返航，A D 转向，W S 升降。","Press F to ride or return, A D to steer, W S to climb and dive.")}</p><div className="adv-vignette" />
    {mode==="prologue"&&<section className="adv-gravity" aria-label={t("引力序章","Gravity prologue")} data-phase={prologuePhase}>
      <div className="adv-gravity__top"><span>{t("起源 / 01","GENESIS / 01")}</span><div><button className="adv-intro-sound" aria-label={muted?t("开启声音","Enable sound"):t("关闭声音","Mute sound")} onClick={toggleMute}><AdventureIcon name={muted?"sound-off":"sound-on"}/><span>{muted?t("开启声音","SOUND ON"):t("关闭声音","SOUND OFF")}</span></button><button disabled={pendingEntry==="land"} onClick={closePrologue}>{pendingEntry==="land"?t("山谷载入中","LOADING THE LAND"):t("直接探索","SKIP TO THE LAND")} <AdventureIcon name="external"/></button></div></div>
      <div className="adv-gravity__caption" aria-live="polite">
        <PrologueCharge amount={prologueAmount} />
        <strong>{prologuePhase==="transit"?t("让光落成山。","LET THE LIGHT BECOME LAND."):prologuePhase==="charged"?t("松开，绘出大陆。","RELEASE. LET THE WORLD FORM."):t("按住名字，打开图册。","HOLD THE NAME. OPEN THE ATLAS.")}</strong>
        <span id="adv-name-input">{prologuePhase==="transit"?`${t("名字 · 星海","NAME · STARFIELD")} · ${worldHeading}`:t("按住 SPACE 蓄力 · 轻触留下回声","HOLD SPACE TO CHARGE · TAP TO LEAVE AN ECHO")}</span>
        <kbd aria-hidden="true">SPACE</kbd>
      </div>
      <p className="adv-gravity__burst adv-sr-only" role="status" aria-live="polite">{shortBurstMessage}</p>
    </section>}
    {debug&&(mode==="prologue"||debugRecording||debugRecordingHref)&&<div className="adv-debug-recording" role="status"><span>{debugRecordingMessage||t("录制主转场：仅画布与世界声音，不含界面字幕。","Transition recording: canvas and world audio only; UI captions excluded.")}</span>{mode==="prologue"&&ready&&!debugRecordingHref&&(debugRecording?<button className="adv-button" onClick={()=>{void finishDebugRecording();}}>{t("停止录制","STOP RECORDING")}</button>:<button className="adv-button" disabled={debugRecordingPending} onClick={()=>{void startDebugRecording();}}>{debugRecordingPending?t("准备中…","PREPARING…"):t("录制主转场","RECORD TRANSITION")}</button>)}{debugRecordingHref&&<a className="adv-button adv-button--primary" href={debugRecordingHref} download={`emerald-star-valley-prologue.${debugRecordingType.includes("mp4")?"mp4":"webm"}`}>{t("下载转场录制","DOWNLOAD TRANSITION")}</a>}</div>}
    {mode==="title"&&<div className="adv-title-tools"><label className="adv-title-quality">
      <span>{t("画质","QUALITY")}</span>
      <select disabled={!hydrated} value={quality} aria-label={t("画质","Graphics quality")} onChange={event=>chooseQuality(event.target.value as QualityMode)}>
        <option value="auto">{t("自动","Auto")}</option>
        <option value="high">{t("高","High")}</option>
        {(desktopLive||quality==="smooth")&&<option value="smooth">{t("高（流畅）","High (Smooth)")}</option>}
        <option value="low">{t("低","Low")}</option>
      </select>
    </label><button onClick={event=>openAbout(true,event.currentTarget)}>{t("关于","ABOUT")}</button><button onClick={event=>openMap(true,event.currentTarget)}>{t("作品","WORKS")}</button><button onClick={toggleMute}><AdventureIcon name={muted?"sound-off":"sound-on"}/>{muted?t("声音关","SOUND OFF"):t("声音开","SOUND ON")}</button><a href={`/${locale}?text=1`} data-visit-text>{t("文字版","TEXT")}</a><a href={locale==="en"?"/zh":"/en"}>{locale==="en"?"中":"EN"}</a></div>}
    {(mode==="title" || (mode==="prologue" && prologuePhase!=="transit"))&&<LoadingRitual departing={mode!=="title"} locale={isZh?"zh":"en"} loading={loading} ready={ready} requested={worldRequested} hydrated={hydrated} pendingEntry={pendingEntry} returning={returning} openingReady={openingReady} onRetryOpening={openingStatus==="failed"?()=>showPrologue():undefined} onSkip={keyboard=>{recordVisit("continue-exploring");start(keyboard);}} onGateEntry={openThroughGate} onWarmEntry={warmAdventureEngine}/> }
    {mode==="text"&&<section className="adv-text-fallback">
      <TextParallaxHero
        locale={locale}
        worldHeading={worldHeading}
        worldName={worldName}
        tagline={t("一个可以走进去的个人世界。","A portfolio you can walk into.")}
        errorMessage={errorMessage}
        headingRef={fallbackHeading}
        onReplayOpening={()=>recordVisit("replay-opening")}
        onEnterWorld={()=>{
          motionOverride.current=true;
          setErrorMessage("");
          setOpeningStatus("loading");
          selectEntry("land",true);
          setMode("title");
          setReduced(false);
          controls.current?.setPaused(false);
          controls.current?.start();
        }}
      />
      <div className="adv-text-fallback__body">
        <div className="adv-fallback-content">{archive}</div>
      </div>
    </section>}
    {mode==="transition"&&<BeaconRelay connected={relayCount} locale={locale}/>}
    {mode==="explore"&&<><header className="adv-hud">
      {ride?<div className="adv-air" data-phase={ride.phase}>
        <div>{ride.phase==="returning"?t("正在返航","Returning home"):ride.phase==="turning"?t("谷边气流 · 自动转向","Rim current · Turning back"):t("星翎 · 翱翔","Starwing · Soaring")}</div>
        <strong>{region}</strong>
        {overProject&&<div>{overProject.name}</div>}
        <small>{ride.altitude} m　·　{ride.seconds} s</small>
      </div>:<div className="adv-hud__mission"><span className="adv-kicker">{callStatus}</span><strong>{finaleSeen?t("归途灯塔已点亮","THE RETURN BEACON IS LIT"):inspecting
        ? t("按 E 查看作品","Press E to inspect"):storyMission(storyTarget,locale)}</strong>
      {signalLine&&<p className="adv-storyline adv-storyline--signal" role="status" data-state={firstSignalHeard?"received":"waiting"}>
        {firstSignalHeard ? radio.reply : <>
          <span className="adv-storyline__call">{openingSignal ? radio.incoming : radio.lostBeacon}</span>
          <span className="adv-storyline__prompt">{desktopLive
            ? t("按 Q 发出信号，跟着蝶群去右侧岔路。","Press Q to send a signal. Follow the butterflies to the right fork.")
            : t("点扫描，等罗盘回信。","Scan to hear the wayfinder’s reply.")}</span>
        </>}
      </p>}<div className="adv-progress" role="status" aria-live="polite" aria-atomic="true" aria-label={t("探索进度","Expedition progress")}><button className="adv-call-trigger" type="button" onClick={event=>openCallLog(event.currentTarget)} aria-label={t("查看灯塔通联记录", "Open beacon call log")}>
        <BeaconContactStrip connected={found}/><small>{found.length} / 3 {t("已发现","FOUND")}</small>
      </button></div></div>}<Compass frame={frame} target={inspecting?nearest:storyTarget} locale={locale} onOpen={opener=>openMap(true,opener)}/><div className="adv-hud__tools"><button onClick={event=>openAbout(true,event.currentTarget)}>{t("关于","ABOUT")}</button><button onClick={event=>openMap(true,event.currentTarget)}>{t("地图","MAP")} <kbd>M</kbd></button><button onClick={toggleMute} aria-label={muted?t("开启声音","Enable sound"):t("静音","Mute")}><AdventureIcon name={muted?"sound-off":"sound-on"}/></button><button className="adv-desktop-pause" onClick={event=>openDialog("pause",event.currentTarget)} aria-label={t("打开暂停菜单","Open pause menu")}><AdventureIcon name="pause"/></button></div></header>
      {(desktopLive||flight)&&<button type="button" className="adv-summon" aria-keyshortcuts="F" disabled={ride?.phase==="returning"} onClick={e=>{e.currentTarget.blur();controls.current?.toggleFlight();}}>
        <svg viewBox="0 0 40 36" aria-hidden="true" fill="currentColor"><path d="M2 4Q17 10 20 23Q23 10 38 4L28 15L35 12L25 21L30 20L20 30L10 20L15 21L5 12L12 15Z"/><path d="m20 6 2 5-2 5-2-5Z"/></svg>
        {flight==="loading"?t("正在呼唤…","Calling…"):ride?t("返回起点","Return home"):t("骑乘星翎飞行","Fly with Starwing")} <kbd>F</kbd>
      </button>}
      {ride?<div className="adv-flight-keys"><span><kbd>A D</kbd> {t("转向","Steer")}</span><span><kbd>W S</kbd> {t("升降","Rise / dive")}</span><span><kbd>SHIFT</kbd> {t("加速","Boost")}</span><span>{t("拖动环顾","Drag to look")}</span></div>:<>
      <BeaconFieldTransmission record={anyDialogOpen?null:transmission} destination={storyTarget} locale={locale}/><div className="adv-hud__location"><span className="adv-kicker">{t("当前区域","CURRENT REGION")}</span><strong>{t("翡翠雨林","EMERALD RAINFOREST")}</strong></div><MiniMap trails={trails} frame={frame} found={found} target={storyTarget} locale={locale}/>{nearest&&<button className="adv-nearby" onClick={()=>canInteract?controls.current?.interact():controls.current?.travel(frame.nearest!)}><span className="adv-nearby__signal"><AdventureIcon name="beacon"/></span><span><small>{t("附近信标","NEARBY BEACON")} / {nearest.number}</small><strong>{isZh?nearest.label:nearest.en}</strong><em>{canInteract?(nearest.id==="beacon"?t("按 E 唤醒归途","PRESS E TO AWAKEN"):t("按 E 进入档案","PRESS E TO ENTER")):t("导航前往","TRAVEL TO")}</em></span></button>}<div className="adv-controls"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> {t("移动","MOVE")}</span><span><kbd>SHIFT</kbd> {t("奔跑","RUN")}</span><span><kbd>SPACE</kbd> {t("跳跃","JUMP")}</span><span><kbd>Q</kbd> {t("扫描","SCAN")}</span><span><kbd>E</kbd> {t("交互","INTERACT")}</span><span>{t("指向照明 · 单击扫描 · 拖动环顾","AIM TO LIGHT · CLICK TO SCAN · DRAG TO LOOK")}</span></div><div className="adv-touch"><div className="adv-stick" onPointerDown={joystickDown} onPointerMove={joystickMove} onPointerUp={joystickUp} onPointerCancel={joystickUp}><span className="adv-stick__thumb">·</span></div><div className="adv-touch__buttons"><button aria-label={t("扫描","SCAN")} onClick={()=>controls.current?.scan()}><AdventureIcon name="scan"/><small>{t("扫描","SCAN")}</small></button><button aria-label={t("跳跃","JUMP")} onClick={()=>controls.current?.jump()}><AdventureIcon name="jump"/><small>{t("跳跃","JUMP")}</small></button><button aria-label={t("奔跑","RUN")} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);controls.current?.setRunning(true);}} onPointerUp={()=>controls.current?.setRunning(false)} onPointerCancel={()=>controls.current?.setRunning(false)}><AdventureIcon name="run"/><small>{t("奔跑","RUN")}</small></button><button aria-label={t("交互","USE")} onClick={()=>controls.current?.interact()}>E<small>{t("使用","USE")}</small></button></div><button className="adv-touch__pause" onClick={event=>openDialog("pause",event.currentTarget)} aria-label={t("打开暂停菜单","Open pause menu")}><AdventureIcon name="pause"/></button></div></>}{secret&&!mapOpen&&<div className="adv-secret" role="status">{secret}</div>}</>}
    {mode==="finale"&&<section className="adv-finale">
      <ShrineFrame variant="finale" vine="tr" />
      <div className="adv-finale__backdrop" aria-hidden="true" data-asset-slot="finale-beacon-awakened">
        <Image src="/images/adventure/finale-beacon-awakened.webp" alt="" fill sizes="100vw" unoptimized />
        <div className="adv-finale__scrim" />
      </div>
      <div className="adv-finale__content">
        <header className="adv-finale__intro">
          <span className="adv-kicker">{t("远征日志 / 终点","FIELD JOURNAL / END OF ROUTE")}</span>
          <h2>{t("世界的另一端，还是我","THE OTHER SIDE OF THE WORLD, STILL ME")}</h2>
          <p>{radio.ending}</p>
        </header>
        <ShrineDivider />
        <div className="adv-finale__transcript">
          <p className="adv-finale__signal"><span className="adv-storyline__label">{t("拼回的原文 / RESTORED CALL","RESTORED CALL")}</span>{reassembledBeaconCall(locale)}</p>
          <p className="adv-finale__signal">{completeBeaconCall(locale)}</p>
        </div>
        <div className="adv-finale__actions"><button className="adv-button adv-button--primary" onClick={()=>{setMode("explore");controls.current?.start();}}>{t("返回大陆","RETURN TO THE LAND")} <AdventureIcon name="external"/></button><button className="adv-button" onClick={event=>openAbout(true,event.currentTarget)}>{t("联系 Zack Shi","CONTACT ZACK SHI")} <AdventureIcon name="external"/></button></div>
        <ContactLinks/>
      </div>
    </section>}
    <dialog ref={pauseDialog} className="adv-dialog adv-dialog--pause" aria-labelledby="adv-pause-heading" onCancel={()=>closeDialog("pause")}>
      <TabletContents closeLabel={t("关闭暂停菜单","Close pause menu")} onClose={()=>closeDialog("pause")} heading={<>
        <span className="adv-kicker">{t("远征日志 / 暂停","FIELD JOURNAL / PAUSED")}</span>
        <h2 id="adv-pause-heading">{t("暂停探索","PAUSED")}</h2>
      </>}>
        <ShrineDivider />
        <div className="adv-pause-actions">
          <button className="adv-button adv-button--primary" onClick={()=>closeDialog("pause")}>{t("继续探索","RESUME EXPEDITION")}</button>
          <button className="adv-button" onClick={event=>openAbout(true,event.currentTarget)}>{t("关于与联系","ABOUT & CONTACT")}</button>
          <button className="adv-button" onClick={toggleFullscreen}>{fullscreen?t("退出全屏","EXIT FULLSCREEN"):t("全屏显示","FULLSCREEN")}</button>
          <button className="adv-button" onClick={()=>{recordVisit("replay-opening");closeDialog("pause");showPrologue();}}>{t("重播序章","Replay prologue")}</button>
          <a className="adv-button" href={`/${locale}?text=1`} data-visit-text>{t("文字版","TEXT EDITION")}</a>
          <a className="adv-button" href={locale==="en"?"/zh":"/en"} lang={locale==="en"?"zh":"en"}>{locale==="en"?"中文":"English"}</a>
          <button className="adv-button" onClick={()=>setRestartConfirm(true)}>{t("重新开始","RESTART")}</button>
          {debug&&<button className="adv-button" onClick={()=>controls.current?.testContextLoss()}>{t("模拟显卡中断","SIMULATE GPU LOSS")}</button>}
        </div>
        {restartConfirm&&<div className="adv-restart-confirm" role="alert">
          <p>{t("这会清除本机的探索进度，确定重新开始吗？","This clears the local expedition progress. Restart?")}</p>
          <button className="adv-button adv-button--primary" onClick={restart}>{t("确定清除并开始","RESET & START")}</button>
          <button className="adv-button" onClick={()=>setRestartConfirm(false)}>{t("取消","CANCEL")}</button>
        </div>}
        <div className="adv-help">
          <strong>{t("操作说明","CONTROLS")}</strong>
          {desktopLive&&<p><kbd>F</kbd> {t("召唤星翎或返航。A / D 转向，W / S 升降，Shift 加速。飞行 42 秒后回到起点。","Call Starwing or return. A / D to steer, W / S to rise or dive, Shift to boost. Return after 42 seconds.")}</p>}
          <p><kbd>W A S D</kbd> {t("移动","move")} · <kbd>SHIFT</kbd> {t("奔跑","run")} · <kbd>SPACE</kbd> {t("跳跃","jump")} · <kbd>Q</kbd> {t("扫描","scan")} · <kbd>E</kbd> {t("交互","interact")} · <kbd>M</kbd> {t("地图","map")}</p>
          <p>{t("移动鼠标照亮地形与装置，单击落点扫描。拖动环顾，滚轮调整镜头距离。","Point to illuminate terrain and instruments. Click to scan that spot, drag to look around, and scroll to adjust camera distance.")}</p>
        </div>
        <fieldset className="adv-quality">
          <legend>{t("画质 / QUALITY","QUALITY")}</legend>
          <p>{desktopLive||quality==="smooth"?t("高（流畅）使用画面重建来提高行走帧率。","High (Smooth) uses image reconstruction to improve frame rates while exploring."):t("自动档会根据帧率调整画质。","Auto adjusts visual quality based on the frame rate.")}</p>
          {(["auto","high","smooth","low"] as const).filter(value=>value!=="smooth"||desktopLive||quality==="smooth").map(value=>
            <label key={value}>
              <input type="radio" name="adventure-quality" checked={quality===value} onChange={()=>chooseQuality(value)}/>
              {{auto:t("自动 Auto","Auto"),high:t("高 High","High"),smooth:t("高（流畅）","High (Smooth)"),low:t("低 Low","Low")}[value]}
            </label>
          )}
        </fieldset>
        <button className="adv-button adv-pause-sound" onClick={toggleMute}>{muted?t("开启声音","ENABLE SOUND"):t("关闭声音","MUTE SOUND")}</button>
      </TabletContents>
    </dialog>
    <dialog ref={mapDialog} className="adv-dialog adv-dialog--map" aria-labelledby="adv-map-heading" onCancel={event=>{
      if(atlasArchive){event.preventDefault();returnFromAtlasArchive();}else closeDialog("map");
    }}>
      <TabletContents closeLabel={t("关闭地图","Close map")} onClose={()=>closeDialog("map")} heading={
        <div className="adv-dialog__head">
          <span className="adv-kicker">{`${t("子午仪地图","FIELD ATLAS")} / ${worldHeading}`}</span>
          <h2 id="adv-map-heading">{t("子午仪地图","MERIDIAN ATLAS")}</h2>
          <p>{ready?t("转动子午仪，循着信标前往。也可以直接打开作品档案。","Follow a beacon, or open its project archive directly."):t("大陆仍在载入，地图准备好后即可前往。","The land is still loading; travel will be available when it is ready.")}</p>
        </div>
      }>
        <ShrineDivider />
        <div className="adv-atlas-layout">
          {mapOpen&&<FieldAtlas initialDestination={storyTarget} archiveOpen={atlasArchive} diagnostics={debug}
            x={frame.x} z={frame.z} heading={frame.heading} found={found} locale={locale} disabled={!ready}
            onTravel={travelFromMap} onTick={()=>controls.current?.atlasTick()}
            onArchive={()=>{recordVisit("archive-open");setAtlasArchive(true);}}
            onSecret={()=>setSecret(t("你绕了世界一圈，它仍然指向你。","A full turn around the world. The needle still finds you."))}/>}
          {atlasArchive?<section className="adv-atlas-archive" aria-label={t("个人档案","Personal archive")}>
            <div className="adv-atlas-archive__head">
              <span className="adv-kicker">{t("个人档案 / ZACK SHI","PERSONAL ARCHIVE / ZACK SHI")}</span>
              <button onClick={returnFromAtlasArchive}>{t("返回信标","BACK TO BEACONS")} <AdventureIcon name="external"/></button>
            </div>
            <div className="adv-atlas-archive__title">
              <TravelerSeal locale={locale} size="sm" />
              <h3 ref={archiveHeading} tabIndex={-1}>{t("旅人手记","TRAVELER'S NOTES")}</h3>
            </div>
            <div className="adv-atlas-archive__copy">{archive}</div>
          </section>:<div>
            <div className="adv-map-list">
              {PLACES.map(p=>{
                const item=projects.find(x=>x.id===p.id);
                const foundPlace=discovered(p.id);
                return <article key={p.id} className={foundPlace?"is-found":"is-locked"}
                  aria-label={`${isZh?p.label:p.en} · ${foundPlace?t("已解锁","Unlocked"):t("尚未发现","Undiscovered")}`}>
                  <span>{p.number}</span>
                  <Image className={item?"adv-project-icon":"adv-project-icon adv-project-icon--beacon"}
                    src={item?.image??`/images/projects/${p.id}-icon.png`} alt="" width={42} height={42} unoptimized/>
                  <div><small>{isZh?p.label:p.en}</small><strong>{item?.name ?? t("归途灯塔","RETURN BEACON")}</strong></div>
                  {item&&<button className="adv-map-list__view" onClick={event=>openDialog("project",event.currentTarget,p.id)}>
                    {t("查看作品","VIEW WORK")}
                  </button>}
                  <button disabled={!ready} onClick={()=>travelFromMap(p.id)}>{t("前往","TRAVEL")} <AdventureIcon name="external"/></button>
                </article>;
              })}
            </div>
            <BeaconCallLog found={found} callReceived={openingSignal||firstSignalHeard||found.length>0}
              replyReceived={firstSignalHeard} locale={locale} logRef={callLog}/>
          </div>}
        </div>
        {secret&&mapOpen&&<p className="adv-atlas-secret" role="status">{secret}</p>}
      </TabletContents>
    </dialog>
    <dialog ref={aboutDialog} className="adv-dialog adv-dialog--about" aria-labelledby="adv-about-heading" onCancel={()=>closeDialog("about")}>
      <TabletContents closeLabel={t("关闭关于","Close about")} onClose={()=>closeDialog("about")} heading={
        <div className="adv-about-header">
          <TravelerSeal locale={locale} size="md" />
          <div>
            <span className="adv-kicker">{t("个人档案 / ZACK SHI","PERSONAL ARCHIVE / ZACK SHI")}</span>
            <h2 id="adv-about-heading">{t("旅人手记","TRAVELER'S NOTES")}</h2>
          </div>
        </div>
      }>
        <ShrineDivider />
        <button className="adv-button adv-about-journey" onClick={event=>{
          recordVisit("archive-open");setAtlasArchive(true);openMap(true,event.currentTarget);
        }}>{t("查看个人经历","View experience")} <AdventureIcon name="external"/></button>
        <div className="adv-about-copy">{children}</div>
        <div className="adv-about-foot">
          <div className="adv-qr">
            <Image loading="lazy" src="/images/generated-ui/wechat-qr.png" width={128} height={128} unoptimized alt={t("微信二维码","WeChat QR code")}/>
            <small>Jay_sz1</small>
          </div>
          <p className="adv-credits">Vanguard by T. Choonyung · Adobe Mixamo<br/>Landscape lighting & stone · Poly Haven (CC0)<br/>
            <a href="/audio/adventure/SOURCES.md" target="_blank" rel="noreferrer">{t("音频来源","Audio credits")}</a>
          </p>
        </div>
      </TabletContents>
    </dialog>
    <dialog ref={projectDialog} className={`adv-dialog adv-dialog--project${liveInspection&&desktopLive?" adv-dialog--inspection":""}`}
      aria-labelledby="adv-project-heading" onCancel={()=>closeDialog("project")} onKeyDownCapture={event=>{
        if(liveInspection&&["w","a","s","d","q","e"].includes(event.key.toLowerCase()))event.stopPropagation();
      }}>
      {project && projectPlace && (liveInspection && desktopLive
        ? <ArchiveInspection project={project} place={projectPlace} locale={locale} onClose={()=>closeDialog("project")}
            onRotate={radians=>controls.current?.rotateInspection(radians)} onStageFraction={setInspectionFraction}/>
        : <TabletContents closeLabel={t("关闭作品","Close project")} onClose={()=>closeDialog("project")} heading={
            <span className="adv-kicker">{t("信标 /","BEACON /")} {projectPlace.number}</span>
          }>
            <ProjectRecord project={project} place={projectPlace} locale={locale} recovered={found.includes(project.id)} />
          </TabletContents>
      )}
    </dialog>
  </div>;
}
