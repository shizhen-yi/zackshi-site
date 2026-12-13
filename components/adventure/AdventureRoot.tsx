"use client";

import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import Image from "next/image";
import {useTranslations} from "next-intl";
import {LoadingRitual} from "./LoadingRitual";
import {useVisitEvents} from "./useVisitEvents";
import {PrologueCharge} from "./PrologueCharge";
import {atlasMarkerIcon,FieldAtlas} from "./FieldAtlas";
import {prepareWordmark} from "@/world/adventure/prepare-wordmark";
import {prepareOpeningTypeface} from "@/world/adventure/intro-typeface";
import {prepareLandscape} from "@/world/adventure/prepare-landscape";
import {profileLink,profileTitle,projectLink,projectTitle} from "@/world/adventure/project-link";
import {ContactLinks} from "@/components/world/ContactLinks";
import {createProgress} from "@/world/state/progress";
import {visitProjectAction} from "@/world/state/visit-events";
import {PLACES, stationInRange, type PlaceId} from "@/world/adventure/places";
import {createTrailNavigation, travelCourse, type TrailPoint} from "@/world/adventure/trail-navigation";
import {FLIGHT,LOOKOUT,facesSkyGardens,nextObjective,objectiveBearing} from "@/world/adventure/navigation";
import {isQualityMode,type QualityMode} from "@/world/adventure/quality";
import type {AdventureControls, AdventureFrame, FlightStatus, InstrumentReading} from "@/world/adventure/types";
import {AdventureIcon, StarwingMark} from "./AdventureIcons";
import {ArchiveInspection, ProjectRecord, ShareLink} from "./ArchiveInspection";
import {BeaconCallLog, BeaconFieldTransmission, BeaconLetter, BeaconRelay} from "./BeaconStoryFragment";
import {TextParallaxHero} from "./TextParallaxHero";
import {ShrineDivider, ShrineFrame} from "./ShrineFrame";
import {recordedSound} from "@/world/adventure/sound-assets";
import {prepareEntryAudioOutput} from "@/world/adventure/entry-audio-output";
import {preloadIntroRecordings} from "@/world/adventure/intro-recordings";
import {inFirstSignalRange,reassembledBeaconCall,storyMission,fieldCall} from "@/world/adventure/beacon-story";
import "./adventure.css";
import "./beacon-story.css";
import "./expedition.css";
import "./shrine-dialogs.css";

export type AdventureProject = {id: "painbomber"|"zhiji"|"virtualpad"; name:string; type:string; summary:string; href:string; image?:string};

type Props = {locale:string; projects:AdventureProject[]; trails:TrailPoint[][]; desktopParticles:number; initialTextEdition:boolean; initialProfile:boolean; archive:ReactNode; children:ReactNode};
const productIds:PlaceId[] = ["painbomber", "zhiji", "virtualpad"];

const loadAdventureEngine = () => import("@/world/adventure/engine");
function TabletContents({closeLabel, onClose, heading, children}: {
  closeLabel: string;
  onClose: () => void;
  heading?: ReactNode;
  children: ReactNode;
}) {
  return <>
    <ShrineFrame variant="tablet" vine="bl" />
    <button className="adv-close" type="button" aria-label={closeLabel} onClick={onClose}>
      <AdventureIcon name="close"/>
    </button>
    {heading&&<header className="adv-dialog__masthead">{heading}</header>}
    <div className="adv-dialog__scroll">{children}</div>
  </>;
}

function awaitingRider(flight:FlightStatus){
  return flight && flight!=="loading" && (flight.phase==="calling" || flight.phase==="perched");
}

function TravelControls({flight, station, atLookout, launchHint, returnLabel, guidedLabel, t, describe}: {
  describe?: boolean;
  atLookout: boolean; launchHint: string; returnLabel: string; guidedLabel: string;
  flight: FlightStatus; station: string | undefined; t: (zh:string, en:string)=>string;
}) {
  const ride = flight === "loading" ? null : flight;
  const landing = ride?.phase === "landing";
  const descending = landing || ride?.phase === "returning";
  const waiting = awaitingRider(flight);
  const keys = descending ? [] : waiting ? [
    ["F", ride?.phase==="perched"?t("上鞍起飞","Mount and fly"):t("取消呼唤","Cancel call")],
    ...ride?.phase==="perched" ? [["Q", guidedLabel]] : [],
    ["W A S D", t("走开","Walk away")],
  ] : ride?.guided && !ride.canLandOnBridge ? [
    ["W A S D",t("接手飞行","Take control")],
    ["F", returnLabel],
  ] : ride ? [
    ["A D", t("转向","Steer")], ["W S", t("爬升 / 俯冲","Climb / dive")],
    ["Shift", t("加速","Boost")],
    ride.canRejoin ? ["Q", guidedLabel] : ["E", t("降落","Land")], ["F", returnLabel],
  ] : [
    ["W A S D", t("移动","Move")], ["Shift", t("奔跑","Run")],
    ["Space", t("跳跃","Jump")], ["F", flight === "loading" ? t("取消呼唤","Cancel call") : t("呼唤星翎","Call Starwing")],
    ...atLookout ? [] : [["Q", t("扫描","Scan")], ["E", t("交互","Interact")]],
  ];
  const tip = landing && !ride.station ? t("星翎正在降落。站上观景台，向南看翡翠星谷。","Starwing is landing. Look south over the valley from the terrace.")
    : landing && station ? t(`正在飞向${station}，落地后按 E 交互。`,`Landing at ${station}. Press E after touchdown to interact.`)
    : descending ? t("星翎正带你返回谷底的出发点。","Starwing is returning to your starting point in the valley.")
    : waiting ? t("上鞍后才开始计时。","The clock starts when you mount. ") + launchHint
    : !ride && atLookout ? t("面向北方的浮岛或南方的山谷，按 F 呼唤星翎。再按 F 起飞，或按 Q 跟随金针。空中按 F 返回谷底。","Face the islands to the north or the valley to the south. Press F to call Starwing, then F to take off or Q to follow the gold needle. Press F in flight to return to the valley.")
    : !ride ? t(`单击扫描，拖动环顾，滚轮缩放。星翎每次可飞 ${FLIGHT.duration} 秒。`,`Click to scan, drag to look and scroll to zoom. Flights last ${FLIGHT.duration} seconds.`)
    : ride.canLandOnBridge ? t("按 E 落在观景台。离开时呼唤星翎，起飞后按 F 返回谷底。","Press E to land on the overlook. Call Starwing to take off and press F in flight to go home.")
    : ride.canRejoin ? t("按 Q 让星翎绕回双瀑，靠近观景台时按 E 降落。","Press Q to circle back to Twin Falls, then E to land near the lookout.")
    : ride.toStation ? t("抵达后自动降落，超时返航。按方向键接手，按 M 改换目的地。","Land on arrival or return when time runs out. Steer to take control or press M to reroute.")
    : ride.guided ? t("星翎会带你飞到双瀑观景台上方。看到观景台提示后，按 E 降落。","Starwing leads you over Twin Falls. Press E when the lookout appears to land.")
    : station ? t(`按 E 降落在${station}，落地后再按 E 交互。`,`Press E to land at ${station}, then E again to interact.`)
    : t(`按 M 选站领航，或在站点 ${FLIGHT.landingRange} 米内按 E 降落。时间耗尽自动返航。`,`Press M to set a course or E within ${FLIGHT.landingRange} m to land. Starwing returns when time runs out.`);
  if(ride&&!descending&&ride.phase!=="calling"){
    keys.push([t("拖动","Drag"),t("环顾","Look around")],[t("滚轮","Scroll"),t("缩放视角","Zoom")]);
  }
  keys.push(["H", t("界面开关","Toggle UI")]);
  if(describe)return <>{keys.map(pair=>pair.join(" ")).join(" · ")} · {t("M 打开地图。","M opens the map. ")}{tip}</>;
  return <div className="adv-help">
    <div className="adv-help__heading">
      <strong>{ride ? <><StarwingMark/>{t("星翎","STARWING")}</> : t("徒步操作","ON FOOT")}</strong>
      {ride && !descending && !waiting && <span>{t("高度","Alt.")} {ride.altitude} m　·　{t("剩余","Time left")} {ride.seconds} s</span>}
    </div>
    <ul>{keys.map(([key,label]) =>
      <li key={key}><kbd>{key}</kbd>{label}</li>
    )}</ul>
    <p>{tip}</p>
  </div>;
}

function revealCallLog(panel: HTMLDetailsElement) {
  panel.open = true;
  panel.querySelector("summary")?.focus();
}

function Wayfinder({frame, target, locale, mission, onOpen, navigate}: {
  navigate?: ReturnType<typeof createTrailNavigation>;
  frame: AdventureFrame; target: (typeof PLACES)[number]; locale: string;
  mission: string; onOpen: (opener: HTMLElement) => void;
}) {
  const {distance, aim} = travelCourse(frame, target, navigate?.(frame, target) ?? []);
  const angle = objectiveBearing(frame, aim, frame.heading) * 180 / Math.PI;
  return <button type="button" className="adv-compass" onClick={event=>onOpen(event.currentTarget)}
    aria-label={locale==="en" ? `Open map · ${target.en}, ${distance} m` : `打开地图 · ${target.label}，${distance} 米`}>
    <svg viewBox="-36 -36 72 72" aria-hidden="true" fill="none">
      <circle r="30" fill="#071e22" fillOpacity=".86" stroke="#ae8247"/>
      <circle r="27.5" stroke="currentColor" strokeOpacity=".72" strokeWidth=".75"/>
      <g transform={`rotate(${frame.heading*180/Math.PI})`}>
        <circle r="24" pathLength="32" stroke="#e8d29e" strokeOpacity=".64" strokeWidth="3" strokeDasharray=".16 .84"/>
        <path d="M-32 0h11m53 0H21M0 32V21" stroke="currentColor" strokeWidth="1.6"/>
        <path d="M0-36 4-29 0-22-4-29Z" fill="#85fbd9" stroke="#113535"/>
      </g>
      <g transform={`rotate(${angle})`}>
        <path fill="#ffecbc" d="M0-24 7 4 0 1-7 4Z"/>
        <path fill="#cf9042" d="M0-24V1L-7 4Z"/>
        <path d="M-4 6 0 17 4 6" fill="#b6ac82"/>
        <circle r="4" fill="#0a332e" stroke="currentColor" strokeWidth="1.5"/>
        <circle r="1.5" fill="#95ffda"/>
      </g>
    </svg>
    <span className="adv-compass__caption"><strong>{mission}</strong><b>{distance} m</b></span>
  </button>;
}

export function AdventureRoot({locale, projects, trails, desktopParticles, initialTextEdition, initialProfile, archive, children}:Props) {
  const recordVisit = useVisitEvents(locale, initialTextEdition);
  const canvas = useRef<HTMLDivElement>(null); const controls = useRef<AdventureControls|null>(null); const mapDialog = useRef<HTMLDialogElement>(null); const aboutDialog = useRef<HTMLDialogElement>(null); const projectDialog = useRef<HTMLDialogElement>(null); const pauseDialog = useRef<HTMLDialogElement>(null); const directPrologueExit = useRef(false);
  const modalOpener = useRef<HTMLElement|null>(null);
  const callLog = useRef<HTMLDetailsElement>(null);
  const finaleHeading=useRef<HTMLHeadingElement>(null);
  const fallbackHeading = useRef<HTMLHeadingElement>(null);
  const callLogRequested = useRef(false);
  const replayOpening = useRef(false);
  const enteredGate = useRef(false);
  const nameAvailable = useRef(false);
  const pendingSpaceHold = useRef(false);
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
  const [found,setFound] = useState<string[]>([]); const [transmission,setTransmission]=useState<Exclude<PlaceId,"beacon">|null>(null); const [returning,setReturning]=useState(false); const [hydrated,setHydrated]=useState(false); const [landing,setLanding]=useState(false);
  const [mode,setMode] = useState<"title"|"prologue"|"explore"|"transition"|"finale"|"text">(initialTextEdition ? "text" : "title"); const [ready,setReady]=useState(false); const [loading,setLoading]=useState(0);
  const textEdition=mode==="text";
  const staticProfile=initialProfile&&!hydrated;
  const browsing=mode==="title"||textEdition;
  const [openingStatus, setOpeningStatus] = useState<"loading" | "ready" | "failed">("loading");
  const openingReady = openingStatus === "ready";
  const [cleanView,setCleanView]=useState(false);
  const [flight,setFlight]=useState<FlightStatus>(null);
  const ride=flight==="loading"?null:flight;
  const [frame,setFrame]=useState<AdventureFrame>({x:0,z:20,heading:0,nearest:null,journey:null,distance:99,moving:false,mode:"title",fps:0});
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
  const alternate=isZh?"en":"zh";
  const worldName=useTranslations("world")("title");
  const homeTitle=useTranslations("meta")("title");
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
  const jumpToArchiveSection = (section: "journey" | "projects" | "contact") => {
    // Keep the game URL and history intact when navigating within the dialog.
    const heading = section === "journey" ? archiveHeading.current
      : mapDialog.current?.querySelector<HTMLElement>(`#${section}`);
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
    heading.scrollIntoView({block: "start"});
  };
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
    else opener?.focus({preventScroll:true});
    // A remote project is a second native modal. Keep its atlas mounted
    // underneath so closing the record restores the dial, scroll and focus.
    if(name!=="project"||live)setMapOpen(name==="map");
    setAboutOpen(name==="about");
    setLiveInspection(name==="project"&&live);
    setProjectOpen(name==="project"?projectId??null:null);
    // Leave the paused scene under the atlas and profile until explicit travel.
    if(name==="pause")setPauseOpen(true);
  },[recordVisit,selectEntry]);
  // Optional score overrides need a head start. The mixer requests the
  // regular wind and cues only when the visitor chooses sound.
  useEffect(()=>{
    if(worldRequested&&!muted)void preloadIntroRecordings();
  },[worldRequested,muted]);
  const closeDialog=useCallback((name:DialogName)=>{
    // Only an in-page preview owns a history entry. A shared link must stay on the site.
    if(name==="project"&&browsing&&history.state?.projectPreview){history.back();return;}
    if(!textEdition&&(name==="project"||(name==="about"&&!projectOpen)))setWorldRequested(true);
    if(name==="map"){setMapOpen(false);setAtlasArchive(false);}
    if(name==="about")setAboutOpen(false);
    if(name==="project"){setLiveInspection(false);setProjectOpen(null);}
    if(name==="pause"){setPauseOpen(false);setRestartConfirm(false);}
  },[browsing,textEdition,projectOpen]);
  const pauseMap=useRef<HTMLButtonElement>(null);
  const leavePause=useCallback(()=>{
    if(!restartConfirm){closeDialog("pause");return;}
    setRestartConfirm(false);
    requestAnimationFrame(()=>pauseDialog.current?.querySelector<HTMLButtonElement>(".adv-reset")?.focus());
  },[restartConfirm,closeDialog]);
  const closeAllDialogs=useCallback(()=>{
    setMapOpen(false);setAboutOpen(false);setProjectOpen(null);setLiveInspection(false);
    setPauseOpen(false);setRestartConfirm(false);setAtlasArchive(false);modalOpener.current=null;
  },[]);
  const openMap=useCallback((opener?:HTMLElement)=>{
    setWorldRequested(true);
    openDialog("map",opener);
  },[openDialog]);
  // The native dialog returns to the same demo, even above an open atlas.
  const contactAuthor = (button: HTMLButtonElement) => {
    button.focus({preventScroll:true});
    recordVisit("about-open");
    setAboutOpen(true);
  };
  const openCallLog = (opener: HTMLElement) => {
    recordVisit("journal-open");
    if (mapOpen && callLog.current) {
      revealCallLog(callLog.current);
      return;
    }
    callLogRequested.current = true;
    openMap(opener);
  };
  const enterLand = useCallback((keyboard = false) => {
    recordVisit("rainforest-ready");
    selectEntry(null, keyboard);
    const view=replayOpening.current ? undefined : progress.groundView();
    progress.markIntroSeen();
    setReturning(true);
    setMode("explore");
    controls.current?.start(view);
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
  useEffect(()=>{
    if(!canvas.current)return;
    let disposed=false;
    if(!hydrated||textEdition||!worldRequested)return;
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
        setReady(false);
        setLoading(0);
      };
      const compact = window.matchMedia("(pointer: coarse)").matches || canvas.current.clientWidth < 700;
      const wordmark = !compact ? prepareWordmark(desktopParticles, startup.signal) : undefined;
      const landscape = prepareLandscape(compact, startup.signal);
      void landscape.then(buffers => { if (buffers) reportStartup(.10); }, () => {});
      void loadAdventureEngine().then(async ({mountAdventure}) => {
        reportStartup(.08);
        // Desktop can play the particle title while the worker builds the valley.
        const buffers = compact ? await landscape : landscape;
        if(disposed)return;
        controls.current=mountAdventure(canvas.current!,{resumeLookout:!compact&&!replayOpening.current&&!!progress.groundView()?.lookout,locale,wordmark,openingTypeface,coveredTitle:true,initialQuality:qualityChoice.current,takeEntryAudio:()=>{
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
        },onGroundView:progress.saveGroundView,onFlight:setFlight,onLoading:setLoading,onFrame:(f:AdventureFrame)=>{
          setFrame(f);
          if(f.journey)setTransmission(null);
          if(f.mode==="finale")setMode(current=>current==="finale"?current:"transition");
        },onDiscover:id=>{
          if (!productIds.includes(id) || progress.found().has(id) || !progress.markFound(id)) return;
          recordVisit(visitProjectAction("discover", id));
          setFound([...progress.found()].filter(item=>productIds.includes(item as PlaceId)));
          setTransmission(id);
        },onInteract:(id:PlaceId)=>{if(productIds.includes(id)){openDialog("project",undefined,id,true);}},onSecret:setSecret,onFatal:failToText,onFinale:()=>{recordVisit("finale-reached");progress.markFinaleSeen();setLanding(false);setCleanView(false);setTransmission(null);setMode("finale");},onBeaconRelay:setRelayCount,onPrologue:(phase,amount)=>{setProloguePhase(phase);setPrologueAmount(amount);},onPrologueShortBurst:announceShortBurst,onSignal:source=>{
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
  },[clearShortBurst,closeAllDialogs,desktopParticles,locale,hydrated,textEdition,worldRequested,progress,announceShortBurst,openDialog,finishDebugRecording,enterName,enterLand,recordVisit,selectEntry]);
  // The real Space event can arrive in the gap between the orb click and the
  // dynamic engine import. Keep only that physical hold; the engine receives
  // it as an argument once the prologue is ready. A release/blur cancels it.
  useEffect(() => {
    const targetIsNativeControl = (target: EventTarget | null) => target instanceof Element && target.closest("input,textarea,select,[contenteditable=true],iframe,a,button:not(.adv-ritual__orb),[role=button]");
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || event.altKey || event.metaKey || event.ctrlKey || event.isComposing || entryRequest.current !== "name" || targetIsNativeControl(event.target)) return;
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
  const restorePreview=useCallback((query:URLSearchParams)=>{
    const id=productIds.find(id=>id===query.get("project"));
    if(!id&&!initialTextEdition&&query.get("about")==="1"){
      openDialog("about",document.querySelector<HTMLButtonElement>(".adv-ritual [data-about]")??undefined);
      return true;
    }
    if(!id)return false;
    const opener=initialTextEdition ? `[data-work-preview="${id}"]` : ".adv-ritual [data-work]";
    openDialog("project",document.querySelector<HTMLButtonElement>(opener)??undefined,id);
    return true;
  },[initialTextEdition,openDialog]);
  useEffect(()=>{
    // A native #projects jump creates a history entry with no router state.
    // Keep it on this route so Back can cancel a pending preview navigation.
    const journalState=history.state;
    const navigate=()=>{
      if(!history.state&&journalState)history.replaceState(journalState,"");
      if(!restorePreview(new URLSearchParams(location.search))){
        if(!textEdition)setWorldRequested(true);
        setAboutOpen(false);
        setProjectOpen(null);
      }
    };
    if(!browsing)return;
    window.addEventListener("popstate",navigate);
    return()=>window.removeEventListener("popstate",navigate);
  },[browsing,textEdition,restorePreview]);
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
      if(restorePreview(query)||initialTextEdition)return;
      if(query.get("explore")==="1"&&!replayOpening.current)selectEntry("land",true);
      else setWorldRequested(true);
    });
    return()=>cancelAnimationFrame(restore);
  },[initialTextEdition,progress,selectEntry,restorePreview]);
  const project=projects.find(p=>p.id===projectOpen);
  useEffect(()=>{
    // Every open record has a shareable address. In the world, keep the
    // atlas, player and camera local to this tab without adding history.
    if(!hydrated)return;
    const profile=mode==="title"&&aboutOpen&&!projectOpen;
    document.title=project?projectTitle(project.name):profile?profileTitle(locale):homeTitle;
    const syncAddress=()=>{
      const url=new URL(location.href);
      const previous=url.searchParams.get("project");
      if(previous===projectOpen&&url.searchParams.get("about")===(profile?"1":null))return;
      if(profile)url.searchParams.set("about","1");
      else url.searchParams.delete("about");
      if(projectOpen)url.searchParams.set("project",projectOpen);
      else url.searchParams.delete("project");
      if(browsing&&projectOpen&&!previous)history.pushState({...history.state,projectPreview:true},"",url);
      else history.replaceState(history.state,"",url);
    };
    syncAddress();
    // Forward to an old homepage preview must not interrupt a live expedition.
    if(browsing)return;
    window.addEventListener("popstate",syncAddress);
    return()=>window.removeEventListener("popstate",syncAddress);
  },[hydrated,browsing,projectOpen,project,homeTitle,mode,aboutOpen,locale]);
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
    const target=e.target instanceof Element?e.target:null;
    if(e.key==="Escape"){
      if(e.isComposing)return;
      if(e.repeat&&mode==="explore"){e.preventDefault();return;}
      if(mode==="finale"&&cleanView){e.preventDefault();setCleanView(false);return;}
      if(mode==="title"&&!projectOpen&&!aboutOpen&&!mapOpen){e.preventDefault();recordVisit("skip-opening");start(true);return;}
      if(mode==="prologue"){e.preventDefault();closePrologue();return;}
      if(aboutOpen){e.preventDefault();closeDialog("about");return;}
      if(projectOpen){e.preventDefault();closeDialog("project");return;}
      if(mapOpen){e.preventDefault();if(atlasArchive)returnFromAtlasArchive();else closeDialog("map");return;}
      if(pauseOpen){e.preventDefault();leavePause();return;}
      if(mode==="explore"){e.preventDefault();openDialog("pause");return;}
    }
    if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
    const hudButton=target?.closest(".adv-hud button,.adv-nearby,.adv-mount button");
    if(mode!=="finale"&&!hudButton&&target?.closest("input,textarea,select,[contenteditable=true],iframe,a,button"))return;
    if(mode==="title"&&!entryRequest.current&&!projectOpen&&!aboutOpen&&!mapOpen&&!e.repeat&&(e.code==="Enter"||e.code==="Space")){
      if(openingReady){e.preventDefault();openThroughGate(muted);return;}
    }
    if((mode==="explore"||mode==="finale")&&!mapOpen&&!aboutOpen&&!projectOpen&&!pauseOpen){
      // After a dialog, Space activates its opener until movement resumes.
      if(hudButton&&!e.repeat&&/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)){
        canvas.current?.querySelector("canvas")?.focus({preventScroll:true});
      }
      if(mode==="explore"&&e.key.toLowerCase()==="m"){e.preventDefault();openMap();}
      if(e.key.toLowerCase()==="h"&&!e.repeat&&!target?.closest("input,textarea,select,[contenteditable=true]")){e.preventDefault();setCleanView(current=>!current);}
    }};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[cleanView,leavePause,mapOpen,atlasArchive,returnFromAtlasArchive,aboutOpen,projectOpen,pauseOpen,mode,openMap,openDialog,closeDialog,closePrologue,start,recordVisit,openingReady,muted,openThroughGate]);
  useEffect(()=>{const media=window.matchMedia("(min-width: 801px) and (pointer: fine)");const sync=()=>setDesktopLive(media.matches);sync();media.addEventListener("change",sync);return()=>media.removeEventListener("change",sync);},[]);
  const previewInstrument=useCallback((input:InstrumentReading)=>controls.current?.previewInstrument(input),[]);
  const inspectStation=useCallback((fraction:number)=>{const id=projectOpen as Exclude<PlaceId,"beacon">|null;controls.current?.inspectStation(liveInspection&&desktopLive&&id?id:null,liveInspection&&desktopLive?fraction:undefined);},[desktopLive,liveInspection,projectOpen]);
  useEffect(()=>{if(!projectOpen||!liveInspection||!desktopLive)controls.current?.inspectStation(null);},[desktopLive,liveInspection,projectOpen]);
  useEffect(()=>{if(projectOpen&&liveInspection&&desktopLive)inspectStation(inspectionFraction);},[inspectStation,inspectionFraction,projectOpen,liveInspection,desktopLive]);
  useEffect(()=>()=>{controls.current?.inspectStation(null);},[]);
  useEffect(()=>{
    // Close the profile before opening its archive so the browser restores
    // focus to the underlying menu before recording the next return target.
    const sync=(dialog:HTMLDialogElement|null,open:boolean)=>{
      if(!dialog||dialog.open===open)return;
      if(!open){dialog.close();return;}
      dialog.showModal();
      if(dialog===mapDialog.current)dialog.querySelector<SVGSVGElement>(".field-atlas__svg")?.focus({preventScroll:true});
    };
    if(!staticProfile)sync(aboutDialog.current,aboutOpen);
    sync(projectDialog.current,!!projectOpen);
    sync(mapDialog.current,mapOpen);
    sync(pauseDialog.current,pauseOpen);
  },[staticProfile,mapOpen,aboutOpen,projectOpen,pauseOpen]);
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
    revealCallLog(panel);
  }, [mapOpen, atlasArchive]);
  useEffect(()=>{controls.current?.setPaused(mapOpen||aboutOpen||!!projectOpen||pauseOpen||mode==="text");},[mapOpen,aboutOpen,projectOpen,pauseOpen,mode]);
  const anyDialogOpen=mapOpen||aboutOpen||!!projectOpen||pauseOpen; const hadDialogOpen=useRef(false);
  useEffect(()=>{if(anyDialogOpen&&!hadDialogOpen.current&&!modalOpener.current){const active=document.activeElement;modalOpener.current=active instanceof HTMLElement&&!active.closest("dialog")?active:null;}if(hadDialogOpen.current&&!anyDialogOpen&&modalOpener.current)restoreModalFocus();hadDialogOpen.current=anyDialogOpen;},[anyDialogOpen,restoreModalFocus]);
  useEffect(() => {
    if (mode !== "explore" || anyDialogOpen || !transmission) return;
    const timer = window.setTimeout(() => setTransmission(current => current === transmission ? null : current), 9000);
    return () => window.clearTimeout(timer);
  }, [anyDialogOpen, mode, transmission]);

  useEffect(() => {
    if(mode==="finale"&&!cleanView)finaleHeading.current?.focus({preventScroll:true});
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
  }, [mode, ready, cleanView]);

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
    setCleanView(false);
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

  const projectPlace=PLACES.find(p=>p.id===projectOpen);
  const returnToLand = () => {
    focusEntryCanvas.current=true;
    setMode("explore");
    controls.current?.start();
  };
  const travelFromMap = (id: PlaceId) => {
    if (!ready) {
      setSecret(t("大陆仍在载入，请稍候。","The land is still loading. Please wait."));
      return;
    }
    // Travel ignores requests while the ending camera still owns the world.
    if(mode==="finale")returnToLand();
    else setMode("explore");
    controls.current?.travel(id);
    closeDialog("map");
    if(pauseOpen)closeDialog("pause");
  };
  const navigate=useMemo(()=>createTrailNavigation(trails),[trails]);
  const passage=frame.journey && PLACES.find(place=>place.id===frame.journey);
  const storyTarget=ride?.objective??passage??nextObjective(frame,found);
  const targetWork=projects.find(work=>work.id===storyTarget.id);
  const below=ride&&PLACES.find(p=>p.id===ride.station);
  const waiting=awaitingRider(flight);
  const descending=ride?.phase==="landing"||ride?.phase==="returning";
  const flying=!!ride&&!waiting&&!descending;
  const mapLabel=flying?t("地图领航","FLIGHT MAP"):desktopLive?t("作品地图","PROJECT MAP"):t("地图","MAP");
  const travelLabel=flying?t("飞往","FLY TO"):t("前往","TRAVEL");
  const bridge=ride&&!ride.toStation&&!below&&(ride.guided || ride.canLandOnBridge || (ride.altitude>58 && frame.z<-44 && Math.abs(frame.x)<48 &&
    (Math.cos(frame.heading)>.3 || frame.z<LOOKOUT.z-LOOKOUT.range)));
  const bridgeDistance=Math.round(Math.hypot(frame.x-LOOKOUT.x,frame.z-LOOKOUT.z));
  const atLookout=!ride&&bridgeDistance<=LOOKOUT.rx+1;
  const destination=targetWork?.name??t("归途灯塔","Beacon");
  const guidedLabel=ride?.canRejoin?t("飞回双瀑","Back to Twin Falls"):ride?.fromLookout?t(`飞往${destination}`,`Fly to ${destination}`):t("飞往双瀑","Fly to Twin Falls");
  const north=facesSkyGardens(frame.heading);
  const leavingNorth=ride?.fromLookout&&north&&!ride.guided&&!ride.canLandOnBridge&&!descending&&bridgeDistance<=LOOKOUT.range;
  const launchHint=ride?.fromLookout ? north ? t("向北飞往浮岛 · 空中按 F 返回谷底","Fly north to the islands · F to return to the valley")
    : t("向南飞入山谷 · 空中按 F 返航","Fly south · Press F in flight to return")
    : t("自由飞行，或让星翎带路","Fly freely or let Starwing lead");
  const returnLabel=ride?.fromLookout ? t("返回谷底","Return to valley") : t("返回起点","Return home");
  const lookoutName=t("双瀑观景台","Twin Falls Lookout");
  const airStatus=ride&&(ride.phase==="turning"?t("谷边气流 · 自动转向","Rim current · Turning back")
    :ride.rimAhead?t("接近谷边 · A / D 转向","Rim ahead · A / D to turn")
    :`${t("高度","Alt.")} ${ride.altitude} m`);
  const bridgeLanding=ride?.canLandOnBridge||ride?.phase==="landing"&&!below;
  const region=bridgeLanding?lookoutName:below?(isZh?below.label:below.en):t("翡翠星谷","Emerald Star Valley");
  const travel={flight,station:below?region:undefined,atLookout,launchHint,returnLabel,guidedLabel,t};
  const localWork=projects.find(work=>work.id===(ride?below:nearest)?.id);
  const radio = fieldCall(locale);
  const signalLine=!found.length&&!canInteract&&(firstSignalHeard||inFirstSignalRange(frame));
  const finaleSeen = found.length===productIds.length && progress.finaleSeen();
  const callStatus = finaleSeen ? t("重读灯塔回信", "READ THE BEACON LETTER")
    : storyTarget.id === "beacon" ? t("等待灯塔接通", "BEACON STANDING BY")
    : found.length || firstSignalHeard ? t("正在追踪信号", "TRACKING THE CALL")
    : t("失联呼叫", "LOST CALL");
  const joystickDown=(e:React.PointerEvent<HTMLDivElement>)=>{e.currentTarget.setPointerCapture(e.pointerId);joystickMove(e);};
  const joystickMove=(e:React.PointerEvent<HTMLDivElement>)=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const r=e.currentTarget.getBoundingClientRect();const dx=(e.clientX-(r.left+r.width/2))/(r.width*.42);const dy=(e.clientY-(r.top+r.height/2))/(r.height*.42);const m=Math.hypot(dx,dy)||1;e.currentTarget.style.setProperty("--stick-x",`${dx/m*Math.min(1,m)*30}px`);e.currentTarget.style.setProperty("--stick-y",`${dy/m*Math.min(1,m)*30}px`);controls.current?.move(Math.max(-1,Math.min(1,dx/m*Math.min(1,m))),Math.max(-1,Math.min(1,-dy/m*Math.min(1,m))));};
  const joystickUp=(e:React.PointerEvent<HTMLDivElement>)=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);e.currentTarget.style.setProperty("--stick-x","0px");e.currentTarget.style.setProperty("--stick-y","0px");controls.current?.move(0,0);};
  return <div className={`adventure-root is-${mode}${liveInspection&&desktopLive?" is-inspection-open":""}`} data-locale={locale} data-clean={desktopLive&&(mode==="explore"||mode==="finale")&&(cleanView||pauseOpen)||undefined} data-natural-landing={landing?"true":undefined} onPointerDownCapture={event=>{const target=event.target instanceof Element?event.target:null;if(target?.closest(".adv-touch__buttons button:nth-child(3)"))controls.current?.atlasTick();}} onClickCapture={event=>{
    const target=event.target instanceof Element?event.target:null;
    const preview=target?.closest<HTMLButtonElement>("button[data-work-preview]");
    if(preview&&(mode==="text"||atlasArchive)){
      preview.focus({preventScroll:true});
      openDialog("project",preview,preview.dataset.workPreview);
    }
    const link=target?.closest<HTMLAnchorElement>("a[data-visit-project],a[data-visit-text]");
    if (link?.dataset.visitProject) recordVisit(visitProjectAction("link",link.dataset.visitProject));
    if (link?.hasAttribute("data-visit-text")) recordVisit("text-edition-open");
    const control=target?.closest("button,a,[role=button],[role=radio],input[type=radio]") as HTMLButtonElement|HTMLAnchorElement|HTMLInputElement|null;if(control&&!control.hasAttribute("disabled")&&!(control instanceof HTMLInputElement&&control.disabled)&&control.getAttribute("aria-disabled")!=="true"&&!target?.closest(".adv-touch__buttons button:nth-child(3),.adv-ritual__gate"))controls.current?.atlasTick(control.closest(".adv-ritual") ? "entry" : undefined);}}>
    <div className="adventure-canvas" ref={canvas} role="group" aria-label={t("三维世界","Three-dimensional world")} aria-describedby="adv-world-instructions" aria-hidden={mode!=="prologue"&&mode!=="explore"}/>
    <p id="adv-world-instructions" className="adv-sr-only" hidden={mode==="text"}>
      {desktopLive&&flight?<TravelControls {...travel} describe/>:<>
        {t("三维世界：使用 W A S D 移动，Shift 奔跑，空格跳跃，Q 扫描，E 交互，M 打开地图。移动鼠标照亮地形，按住拖动环顾。","Three-dimensional world: use W A S D to move, Shift to run, Space jump, Q scan, E interact, and M open the map. Move the pointer to illuminate the terrain; hold and drag to look around.")}
        {desktopLive&&t("按 F 呼唤星翎，等它落地再按 F 上鞍，飞行中按 F 返航。A D 转向，W S 升降，飞近站点按 E 降落。H 隐藏或显示界面。","Press F to call Starwing, again to mount after landing and once in the air to return. A D to steer, W S to climb and dive, E to land near a station. H toggles the interface.")}
      </>}
    </p>
    <div className="adv-vignette" />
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
    </label><a href={`/${locale}?text=1`} data-visit-text>{t("文字版","TEXT")}</a><a href={locale==="en"?"/zh":"/en"}>{locale==="en"?"中":"EN"}</a></div>}
    {(mode==="title" || (mode==="prologue" && prologuePhase!=="transit"))&&<LoadingRitual departing={mode!=="title"} locale={isZh?"zh":"en"} loading={loading} ready={ready} requested={worldRequested} hydrated={hydrated} pendingEntry={pendingEntry} returning={returning} openingReady={openingReady} onRetryOpening={openingStatus==="failed"?()=>showPrologue():undefined} onSkip={keyboard=>{recordVisit(returning?"continue-exploring":"skip-opening");start(keyboard);}} onGateEntry={openThroughGate}
      directory={<>
        <button type="button" data-work onClick={event=>openDialog("project",event.currentTarget,projects[0].id)}>{t("查看作品","Projects")}</button>
        <button type="button" data-about onClick={event=>openDialog("about",event.currentTarget)}>{t("关于与联系","About & contact")}</button>
      </>}/> }
    {mode==="text"&&<section className="adv-text-fallback">
      <TextParallaxHero
        locale={locale}
        worldName={worldName}
        errorMessage={errorMessage}
        headingRef={fallbackHeading}
        onReplayOpening={()=>recordVisit("replay-opening")}
        onEnterWorld={()=>{
          setErrorMessage("");
          setOpeningStatus("loading");
          selectEntry("land",true);
          setMode("title");
          controls.current?.setPaused(false);
          controls.current?.start();
        }}
      />
      <div className="adv-text-fallback__body adv-fallback-content" data-ready={hydrated||undefined}>{archive}</div>
    </section>}
    {mode==="transition"&&<BeaconRelay connected={relayCount} locale={locale} projects={projects}/>}
    {mode==="explore"&&<>
      <header className="adv-hud">
        {passage ? <div key={passage.id} className="adv-passage" role="status">
          <span>{atlasMarkerIcon(passage.id)} {passage.number}　{targetWork?.name??t("终章","Finale")}</span>
          <strong><span className="adv-sr-only">{t("前往","Travelling to ")}</span>{isZh?passage.label:passage.en}</strong>
        </div> : ride ? <div className="adv-air" data-phase={ride.phase} data-guided={ride.guided||undefined} data-ending={ride.seconds<=7||undefined}>
          {waiting?<strong>{t("星翎","STARWING")}</strong>:ride.canRejoin?
            <strong><button type="button" aria-keyshortcuts="Q" onClick={()=>controls.current?.toggleFlight(true)}>
              {guidedLabel} · {bridgeDistance} m <kbd>Q</kbd>
            </button></strong>:leavingNorth?<strong>{t("北境浮岛","Northern Isles")}</strong>:bridge&&!descending?
            <strong>{lookoutName} {ride.canLandOnBridge?t("· 已抵达","· Arrived"):`· ${bridgeDistance} m`}</strong>:descending||below?<strong>{localWork?.name??region}</strong>:
            <Wayfinder frame={frame} target={storyTarget} locale={locale} onOpen={openMap}
              mission={isZh?storyTarget.label:storyTarget.en}/>}
          <small>{waiting?launchHint:ride.phase==="landing"?t("正在降落","Landing"):ride.phase==="returning"?t("正在返航","Returning home"):`${airStatus}　 /　${ride.seconds} s`}</small>
          {!waiting&&!descending&&<span><i style={{transform:`scaleX(${ride.seconds / FLIGHT.duration})`}}/></span>}
        </div> : atLookout?<div className="adv-hud__mission" data-lookout>
          <span className="adv-kicker">{lookoutName}　·　{LOOKOUT.y} m</span>
          <p className="adv-storyline">{north?t("按 F 呼唤星翎，再按 F 飞向浮岛。","Press F to call Starwing, then F to fly to the islands."):t(`金针指向${destination}。转身向北可飞往浮岛。`,`Gold points to ${destination}. Face north to fly to the islands.`)}</p>
        </div>:<div className="adv-hud__mission">
          <div className="adv-progress" data-complete={finaleSeen||undefined} role="status" aria-live="polite" aria-atomic="true">
            <button className="adv-call-trigger" type="button" onClick={event=>openCallLog(event.currentTarget)}
              aria-label={finaleSeen?callStatus:t("查看灯塔通联记录", "Open beacon call log")}>
              {finaleSeen&&<StarwingMark/>}
              <span className="adv-kicker">{callStatus}</span>
              <small>{found.length} / 3</small>
            </button>
            {desktopLive&&targetWork&&<span>{targetWork.name}</span>}
          </div>
          {!finaleSeen&&<Wayfinder frame={frame} target={storyTarget} locale={locale} navigate={navigate} onOpen={openMap}
            mission={storyMission(storyTarget,locale)} />}
          {signalLine&&<p key={String(firstSignalHeard)} className="adv-storyline adv-storyline--signal" role="status" data-state={firstSignalHeard?"received":"waiting"}>
            {firstSignalHeard ? radio.reply : <>
              <span>{openingSignal ? radio.incoming : radio.lostBeacon}</span>
              <span className="adv-storyline__prompt">{desktopLive
                ? t("按 Q 发出信号，跟着蝶群走。","Press Q to send a signal. Follow the butterflies.")
                : t("点扫描，等待回信。","Scan to hear the wayfinder’s reply.")}</span>
            </>}
          </p>}
          <BeaconFieldTransmission record={anyDialogOpen?null:transmission} destination={storyTarget} locale={locale}/>
        </div>}
        <nav className="adv-hud__tools">
          <button onClick={event=>openDialog("about",event.currentTarget)}>{t("关于","ABOUT")}</button>
          <button onClick={event=>openMap(event.currentTarget)}>{mapLabel} <kbd>M</kbd></button>
          <button onClick={toggleMute} aria-label={muted?t("开启声音","Enable sound"):t("静音","Mute")}><AdventureIcon name={muted?"sound-off":"sound-on"}/></button>
          <button className="adv-desktop-pause" onClick={event=>openDialog("pause",event.currentTarget)} aria-label={t("打开暂停菜单","Open pause menu")}><AdventureIcon name="pause"/></button>
        </nav>
      </header>
      {(below||bridgeLanding)&&!descending&&<button className="adv-nearby adv-land" aria-keyshortcuts="E" onClick={()=>controls.current?.interact()}>
        <strong>{region}</strong><em><kbd>E</kbd> {t("降落","LAND")}</em>
      </button>}
      {!passage&&(desktopLive||flight)&&!descending&&<div className="adv-mount">
        <button type="button" className="adv-summon" aria-keyshortcuts="F" onClick={e=>{e.currentTarget.blur();controls.current?.toggleFlight();}}>
          <StarwingMark/>{flight==="loading"||ride?.phase==="calling"?t("正在呼唤…","Calling…"):waiting?t("上鞍起飞","Mount and fly"):ride?returnLabel:t("呼唤星翎","Call Starwing")} <kbd>F</kbd>
        </button>
        {ride?.phase==="perched"&&<button className="adv-guided" aria-keyshortcuts="Q" onClick={()=>controls.current?.toggleFlight(true)}>
          {guidedLabel} <kbd>Q</kbd>
        </button>}
      </div>}
      {waiting?<div className="adv-controls"><span><kbd>W A S D</kbd> {t("走开","Walk away")}</span></div>:ride?(!descending&&!below&&!bridgeLanding&&<div className="adv-controls adv-flight-keys">
        {ride.guided?<span><kbd>W A S D</kbd> {t("接手飞行","Take control")}</span>:<>
          <span><kbd>A D</kbd> {t("转向","Steer")}</span><span><kbd>W S</kbd> {t("升降","Rise / dive")}</span>
          <span><kbd>Shift</kbd> {t("加速","Boost")}</span>
        </>}
        {ride.toStation?<span>{t("抵达后自动降落","Auto-land on arrival")}</span>:<>
          <span className="adv-look">{t("拖动环顾","Drag to look")}</span>
          <span>{t("滚轮缩放","Scroll to zoom")}</span>
        </>}
        <span><kbd>H</kbd> {t("隐藏界面","Hide UI")}</span>
      </div>):<>
        {nearest&&canInteract ? <button className="adv-nearby" aria-keyshortcuts="E" onClick={()=>controls.current?.interact()}>
          <strong>{isZh?nearest.label:nearest.en}{desktopLive&&localWork&&` · ${localWork.name}`}</strong>
          <em>{t("按 ","PRESS ")}<kbd>E</kbd> {nearest.id!=="beacon" ? t("查看作品","TO INSPECT")
            : finaleSeen ? t("重播终章","TO REPLAY THE FINALE")
            : found.length===3 ? t("唤醒归途","TO AWAKEN") : t("查看点亮条件","FOR REQUIREMENTS")}</em>
        </button> : !passage&&<div className="adv-controls">
          <span><kbd>W A S D</kbd> {t("移动","Move")}</span><span>{t("拖动环顾","Drag to look")}</span>
          {atLookout?<span><kbd>Space</kbd> {t("跳跃","Jump")}</span>:(!signalLine||firstSignalHeard)&&<span><kbd>Q</kbd> {t("扫描","Scan")}</span>}
          <span><kbd>H</kbd> {t("隐藏界面","Hide UI")}</span>
          <span><kbd>Esc</kbd> {t("帮助","Help")}</span>
        </div>}
        <div className="adv-touch"><div className="adv-stick" onPointerDown={joystickDown} onPointerMove={joystickMove} onPointerUp={joystickUp} onPointerCancel={joystickUp}><span className="adv-stick__thumb">·</span></div><div className="adv-touch__buttons"><button aria-label={t("扫描","SCAN")} onClick={()=>controls.current?.scan()}><AdventureIcon name="scan"/><small>{t("扫描","SCAN")}</small></button><button aria-label={t("跳跃","JUMP")} onClick={()=>controls.current?.jump()}><AdventureIcon name="jump"/><small>{t("跳跃","JUMP")}</small></button><button aria-label={t("奔跑","RUN")} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);controls.current?.setRunning(true);}} onPointerUp={()=>controls.current?.setRunning(false)} onPointerCancel={()=>controls.current?.setRunning(false)}><AdventureIcon name="run"/><small>{t("奔跑","RUN")}</small></button><button aria-label={t("交互","USE")} onClick={()=>controls.current?.interact()}>E<small>{t("使用","USE")}</small></button></div><button className="adv-touch__pause" onClick={event=>openDialog("pause",event.currentTarget)} aria-label={t("打开暂停菜单","Open pause menu")}><AdventureIcon name="pause"/></button></div></>}{secret&&!mapOpen&&<div className="adv-secret" role="status">{secret}</div>}</>}
    {mode==="finale"&&<section className="adv-finale" aria-labelledby="adv-last-call">
      <div className="adv-finale__content">
        <header>
          <div className="adv-letterhead">
            <StarwingMark/>
            <span className="adv-kicker">{t("北岸灯塔的回信","A LETTER FROM THE BEACON")}</span>
            {desktopLive&&<span><kbd>H</kbd> {t("隐藏界面","Hide UI")}</span>}
          </div>
          <h2 id="adv-last-call" ref={finaleHeading} tabIndex={-1}>{t("世界的另一端，还是我","THE OTHER SIDE OF THE WORLD, STILL ME")}</h2>
          <p>{radio.ending}</p>
        </header>
        <ShrineDivider />
        <div className="adv-finale__transcript">
          <details>
            <summary>{t("三段通话记录","Three recordings")}</summary>
            <p className="adv-finale__signal">{reassembledBeaconCall(locale)}</p>
          </details>
          <BeaconLetter locale={locale}/>
        </div>
        <div className="adv-finale__actions">
          <button className="adv-button adv-button--primary" onClick={returnToLand}>{t("返回大陆","RETURN TO THE LAND")}</button>
          <button className="adv-button" onClick={event=>openDialog("about",event.currentTarget)}>{t("联系 Zack Shi","CONTACT ZACK SHI")}</button>
        </div>
        <ContactLinks/>
      </div>
    </section>}
    <dialog ref={pauseDialog} className="adv-dialog adv-dialog--pause" aria-labelledby="adv-pause-heading"
      onCancel={event=>{event.preventDefault();leavePause();}} onKeyDown={event=>{
        if(event.code==="KeyM"&&!event.repeat&&!event.nativeEvent.isComposing&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!restartConfirm){
          event.preventDefault();
          pauseMap.current?.click();
        }
      }}>
      <TabletContents closeLabel={restartConfirm?t("取消重新开始","Cancel restart"):t("关闭暂停菜单","Close pause menu")} onClose={leavePause}>
        <div className="adv-pause-menu">
          <header className="adv-dialog__masthead">
            <span className="adv-kicker">{worldHeading} · {t("信标","Beacons")} {found.length}/3</span>
            <h2 id="adv-pause-heading">{t("暂停探索","PAUSED")}</h2>
          </header>
          {restartConfirm ? <div key="reset" className="adv-restart-confirm" role="alert">
            <p>{t("这会清除本机的探索进度，确定重新开始吗？","This clears the local expedition progress. Restart?")}</p>
            <button autoFocus className="adv-button adv-button--primary" onClick={leavePause}>{t("取消","CANCEL")}</button>
            <button className="adv-button adv-reset" onClick={restart}>{t("确定清除并开始","RESET & START")}</button>
          </div> : <div className="adv-pause-actions">
            <button className="adv-button adv-button--primary" onClick={leavePause}>{t("继续探索","RESUME EXPEDITION")} <kbd aria-hidden="true">Esc</kbd></button>
            <button ref={pauseMap} className="adv-button" aria-keyshortcuts="M" onClick={event=>openMap(event.currentTarget)}>{mapLabel} <kbd aria-hidden="true">M</kbd></button>
            <button className="adv-button" onClick={event=>openDialog("about",event.currentTarget)}>{t("关于与联系","ABOUT & CONTACT")}</button>
            <button className="adv-button" onClick={()=>{recordVisit("replay-opening");closeDialog("pause");showPrologue();}}>{t("重播序章","Replay prologue")}</button>
            <a className="adv-button" href={`/${locale}?text=1`} data-visit-text>{t("文字版","TEXT EDITION")}</a>
            <a className="adv-button" href={locale==="en"?"/zh?explore=1":"/en?explore=1"} lang={locale==="en"?"zh":"en"}>{locale==="en"?"中文":"English"}</a>
            <button className="adv-button adv-reset" onClick={()=>setRestartConfirm(true)}>{t("重新开始","RESTART")}</button>
            {debug&&<button className="adv-button" onClick={()=>controls.current?.testContextLoss()}>{t("模拟显卡中断","SIMULATE GPU LOSS")}</button>}
          </div>}
        </div>
        {!restartConfirm&&<div className="adv-settings">
          {desktopLive ? pauseOpen && <TravelControls {...travel}/> : <div className="adv-help">
            <strong>{t("操作说明","CONTROLS")}</strong>
            <p><kbd>W A S D</kbd> {t("移动","move")} · <kbd>SHIFT</kbd> {t("奔跑","run")} · <kbd>SPACE</kbd> {t("跳跃","jump")} · <kbd>Q</kbd> {t("扫描","scan")} · <kbd>E</kbd> {t("交互","interact")} · <kbd>M</kbd> {t("地图","map")}</p>
            <p>{t("移动鼠标照亮地形与装置，单击落点扫描。拖动环顾，滚轮调整镜头距离。","Point to illuminate terrain and instruments. Click to scan that spot, drag to look around, and scroll to adjust camera distance.")}</p>
          </div>}
          <fieldset className="adv-quality">
            <legend>{t("画质","QUALITY")}</legend>
            {(["auto","high","smooth","low"] as const).filter(value=>value!=="smooth"||desktopLive||quality==="smooth").map(value=>
              <label key={value}>
                <input type="radio" name="adventure-quality" checked={quality===value} onChange={()=>chooseQuality(value)}/>
                {{auto:t("自动","Auto"),high:t("高","High"),smooth:t("高（流畅）","High (Smooth)"),low:t("低","Low")}[value]}
              </label>
            )}
            <p>{quality==="auto" ? t("自动根据帧率调整画面清晰度。","Auto adjusts resolution to match the frame rate.")
              : quality==="high" && desktopLive ? t("若画面卡顿，试试「高（流畅）」。","Try High (Smooth) if movement stutters.")
              : quality==="smooth" ? t("保留高画质光影，优先保证流畅度。","Keeps high-quality lighting and favors smoother motion.")
              : quality==="low" ? t("减少特效，降低显卡负担。","Fewer effects reduce the load on your graphics card.")
              : t("优先保留画面细节。","Prioritizes detail.")}</p>
          </fieldset>
          <div className="adv-pause-switches">
            <button className="adv-button" onClick={toggleFullscreen}>{fullscreen?t("退出全屏","EXIT FULLSCREEN"):t("全屏显示","FULLSCREEN")}</button>
            <button className="adv-button adv-pause-sound" onClick={toggleMute}><AdventureIcon name={muted?"sound-off":"sound-on"}/>{muted?t("开启声音","ENABLE SOUND"):t("关闭声音","MUTE SOUND")}</button>
          </div>
        </div>}
      </TabletContents>
    </dialog>
    <dialog ref={mapDialog} className="adv-dialog adv-dialog--map" aria-labelledby="adv-map-heading" onCancel={event=>{
      if(atlasArchive){event.preventDefault();returnFromAtlasArchive();}else closeDialog("map");
    }}>
      <TabletContents closeLabel={t("关闭地图","Close map")} onClose={()=>closeDialog("map")} heading={
        <div className="adv-dialog__head">
          <span className="adv-kicker">{worldHeading}</span>
          <h2 id="adv-map-heading">{t("地图与作品","Atlas & projects")}</h2>
          {atlasArchive ? <nav className="adv-archive-links" aria-label={t("档案目录","Archive sections")}>
            <button onClick={()=>jumpToArchiveSection("journey")}>{t("个人经历","Experience")}</button>
            <button onClick={()=>jumpToArchiveSection("projects")}>{t("开源作品","Projects")}</button>
            <button onClick={()=>jumpToArchiveSection("contact")}>{t("联系方式","Contact")}</button>
          </nav> : <p>{descending?t("正在降落，可以先试用作品。","Landing. You can still try a project."):flying?t(`还能飞 ${ride.seconds} 秒。选个站点，星翎会带你降落。`,`${ride.seconds} s left. Pick a station to fly there and land.`):ready?t("点作品试用。拖动金针或按 ← → 选站，回车前往。","Try a project or pick a stop with ← →. Enter to travel."):t("地形正在载入，你可以先查看作品。","You can browse projects while the valley loads.")}</p>}
        </div>
      }>
        {mapOpen&&<FieldAtlas navigate={navigate} initialDestination={storyTarget} archiveOpen={atlasArchive} diagnostics={debug}
            x={frame.x} z={frame.z} heading={frame.heading} airborne={atLookout||!!ride&&(!waiting||ride.fromLookout)} found={found} locale={locale} travelLabel={travelLabel} disabled={!ready||descending}
            onTravel={travelFromMap} onTick={()=>controls.current?.atlasTick()}
            onArchive={()=>{recordVisit("archive-open");setAtlasArchive(true);}}
            onSecret={()=>setSecret(t("你绕了世界一圈，它仍然指向你。","A full turn around the world. The needle still finds you."))}>
          {selected=>atlasArchive?<section className="adv-atlas-archive" aria-label={t("个人档案","Personal archive")}>
            <div className="adv-atlas-archive__head">
              <div className="adv-atlas-archive__title">
                <Image className="adv-traveler-seal" src="/images/adventure/traveler-seal.webp" alt="" width={48} height={48}/>
                <h3 ref={archiveHeading} tabIndex={-1}>{t("旅人手记","TRAVELER'S NOTES")}</h3>
              </div>
              <button onClick={returnFromAtlasArchive}>{t("返回信标","BACK TO BEACONS")}</button>
            </div>
            <div className="adv-atlas-archive__copy">{archive}</div>
          </section>:<div>
            <div className="adv-map-list">
              {PLACES.map(p=>{
                const item=projects.find(x=>x.id===p.id);
                const foundPlace=discovered(p.id);
                const purpose={
                  painbomber:t("给待办设到期提醒","Set a deadline reminder"),
                  zhiji:t("把一句话拆成日程","Turn a note into a schedule"),
                  virtualpad:t("用手机当游戏手柄","Use a phone as a gamepad"),
                  beacon:finaleSeen?callStatus:foundPlace?t("三枚信标已集齐","All three beacons found"):t("找到三枚信标后点亮","Find three beacons to relight it"),
                }[p.id];
                const record=<><Image src={item?`/images/projects/${p.id}-relic.webp`:"/images/adventure/finale-beacon-awakened.webp"}
                  alt="" width={256} height={144}/>
                  <span>
                    <small>{p.number}　{item?(isZh?p.label:p.en.replace(/^THE /,"")):t("终章","FINALE")}</small>
                    <strong>{item?.name??t("归途灯塔","Return Beacon")}</strong>
                    {purpose}
                  </span>
                </>;
                return <article key={p.id} aria-current={selected===p.id||undefined} className={foundPlace?"is-found":"is-locked"}
                  aria-label={`${isZh?p.label:p.en} · ${foundPlace?t("已解锁","Unlocked"):t("尚未发现","Undiscovered")}`}>
                  {item ? <button className="adv-map-list__view" aria-label={`${t("查看作品","VIEW WORK")} · ${item.name} · ${purpose}`}
                    onClick={event=>openDialog("project",event.currentTarget,p.id)}>
                    {record}
                  </button> : finaleSeen ? <button className="adv-map-list__view" aria-label={callStatus}
                    onClick={event=>openCallLog(event.currentTarget)}>{record}</button> : <div>{record}</div>}
                  <button className="adv-map-list__travel" disabled={!ready||descending} onClick={()=>travelFromMap(p.id)}
                    aria-label={isZh?`${travelLabel}${p.label}`:`${flying?"FLY":"TRAVEL"} TO ${p.en}`}>{travelLabel} {atlasMarkerIcon(p.id)}</button>
                </article>;
              })}
            </div>
            <BeaconCallLog found={found} callReceived={openingSignal||firstSignalHeard||found.length>0}
              replyReceived={firstSignalHeard} finaleSeen={finaleSeen} locale={locale} logRef={callLog}/>
          </div>}
        </FieldAtlas>}
        {secret&&mapOpen&&<p className="adv-atlas-secret" role="status">{secret}</p>}
      </TabletContents>
    </dialog>
    <dialog ref={aboutDialog} open={staticProfile||undefined} data-static={staticProfile||undefined} className="adv-dialog adv-dialog--about" aria-labelledby="adv-about-heading" onCancel={()=>closeDialog("about")}>
      <TabletContents closeLabel={t("关闭关于","Close about")} onClose={()=>closeDialog("about")} heading={
        <div className="adv-about-header">
          <StarwingMark/>
          <div>
            <span className="adv-kicker">{t("ZACK SHI　/　AI 产品经理","AI PRODUCT MANAGER")}</span>
            <h2 id="adv-about-heading">{t("师贞祎","Zack Shi")}</h2>
          </div>
        </div>
      }>
        {(staticProfile||aboutOpen)&&<>
          <div className="adv-profile">
            <div>
              {children}
              {project ? <button className="adv-button adv-about-journey" onClick={()=>closeDialog("about")}>
                ← {t("回到","Back to")} {project.name}
              </button> : !worldRequested ? <a className="adv-button adv-about-journey" href={`/${locale}?text=1#journey`} target="_blank" rel="noreferrer">
                {t("查看个人经历与项目","View experience & projects")} <AdventureIcon name="external"/>
              </a> : <button className="adv-button adv-about-journey" onClick={event=>{
                recordVisit("archive-open");setAtlasArchive(true);openMap(event.currentTarget);
              }}>{t("查看个人经历与项目","View experience & projects")} <AdventureIcon name="external"/></button>}
            </div>
            <div className="adv-qr">
              <ContactLinks/>
              <Image src="/images/generated-ui/wechat-qr.png" width={135} height={135} unoptimized alt={t("微信二维码","WeChat QR code")}/>
            </div>
          </div>
          <footer className="adv-profile-footer">
            <details className="adv-credits">
              <summary>{t("美术与音频来源","Art & audio credits")}</summary>
              Vanguard by T. Choonyung · Adobe Mixamo<br/>Landscape lighting & stone · Poly Haven (CC0)<br/>
              <a href="/audio/adventure/SOURCES.md" target="_blank" rel="noreferrer">{t("音频来源","Audio credits")}</a>
            </details>
            <a href={profileLink(alternate)} hrefLang={alternate} lang={alternate} target="_blank" rel="noreferrer">
              {t("English","中文")} <AdventureIcon name="external"/>
            </a>
            {hydrated&&<ShareLink locale={locale}/>}
          </footer>
        </>}
      </TabletContents>
    </dialog>
    <dialog ref={projectDialog} className={`adv-dialog adv-dialog--project${liveInspection&&desktopLive?" adv-dialog--inspection":""}`}
      aria-labelledby="adv-project-heading" onCancel={()=>closeDialog("project")} onKeyDown={event=>{
        if(event.nativeEvent.isComposing || (liveInspection && ["w","a","s","d","q","e"].includes(event.key.toLowerCase())))event.stopPropagation();
      }}>
      {project && projectPlace && (liveInspection && desktopLive
        ? <ArchiveInspection onSample={previewInstrument} onContact={contactAuthor} project={project} place={projectPlace} locale={locale} recovered={found.includes(project.id)} onClose={()=>closeDialog("project")}
            onRotate={radians=>controls.current?.rotateInspection(radians)} onStageFraction={setInspectionFraction}/>
        : <TabletContents closeLabel={t("关闭作品","Close project")} onClose={()=>closeDialog("project")} heading={
            <nav className="adv-works" aria-label={t("选择作品","Select a project")}>
              {projects.map((work,i)=><button type="button" key={work.id} aria-pressed={work.id===project.id}
                onClick={event=>{if(work.id!==project.id)openDialog("project",event.currentTarget,work.id);}}>
                <small aria-hidden="true">0{i+1}</small>{work.name}
              </button>)}
              {browsing&&<a href={projectLink(alternate,project.id,textEdition)} hrefLang={alternate} lang={alternate}
                target="_blank" rel="noreferrer" aria-label={t("English (opens in a new tab)","中文（在新标签页打开）")}>
                {t("English","中文")} <AdventureIcon name="external"/>
              </a>}
            </nav>
          }>
            <ProjectRecord onContact={contactAuthor} key={project.id} project={project} place={projectPlace} locale={locale} recovered={found.includes(project.id)} />
          </TabletContents>
      )}
    </dialog>
  </div>;
}
