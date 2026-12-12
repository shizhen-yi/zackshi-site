import {useState, type ReactNode} from "react";
import {useTranslations} from "next-intl";
import {loadingPercent} from "./loading-readout";
import "./loading-ritual.css";

const stillStars = Array.from({length:116},(_,index)=>{
  const turn = (index+1)*2.39996323;
  const radius = Math.sqrt((index+.5)/116);
  const light = (Math.sin(index*45.1)+1)*.5;
  return {left: 50 + Math.cos(turn)*radius*69 + "%", top: 50 + Math.sin(turn)*radius*69 + "%",
    width: light>.975 ? 2 : 1, height: light>.975 ? 2 : 1, opacity: .18+light*.58};
});

export interface LoadingRitualProps {
  directory: ReactNode;
  locale: "zh" | "en";
  departing: boolean;
  loading: number;
  ready: boolean;
  requested: boolean;
  hydrated: boolean;
  openingReady: boolean;
  pendingEntry: "name" | "land" | null;
  returning: boolean;
  onRetryOpening?: () => void;
  onSkip: (keyboard: boolean) => void;
  onGateEntry: (muted: boolean) => void;
}

/**
 * Focusable entry controls stay separate from the painted wordmark and
 * from the live particle canvas that takes over during the prologue.
 */
export function LoadingRitual({
  directory,
  locale,
  departing,
  loading,
  ready,
  requested,
  hydrated,
  openingReady,
  pendingEntry,
  returning,
  onRetryOpening,
  onSkip,
  onGateEntry,
}: LoadingRitualProps) {
  const isZh = locale === "zh";
  const gate = !departing;
  const [activated,setActivated] = useState(false);

  const worldName = useTranslations("world")("title");
  const percent = loadingPercent(loading, ready);

  const copy = isZh
    ? {
        continue: "继续探索",
        status: !hydrated ? "正在打开星谷" : onRetryOpening ? "开场暂时无法加载" : !requested ? "正在准备场景" : ready ? "场景已就绪" : openingReady ? "开场已就绪，正在载入地形" : "正在载入场景",
        percent: "场景同步",
        accessibleName: `继续探索${worldName}`,
      }
    : {
        continue: "Continue expedition",
        status: !hydrated ? "OPENING THE VALLEY" : onRetryOpening ? "OPENING UNAVAILABLE" : !requested ? "PREPARING SCENE" : ready ? "SCENE READY" : openingReady ? "OPENING READY · LOADING TERRAIN" : "LOADING SCENE",
        percent: "SCENE SYNC",
        accessibleName: "Continue the expedition",
      };

  return (
    <section className="adv-ritual" inert={departing && ready} aria-hidden={(departing && ready) || undefined}
      data-enter-gate={gate || undefined} data-hydrated={hydrated || undefined} data-departing={departing || undefined}
      data-loading-complete={ready || undefined}
      data-entry={pendingEntry ?? undefined} aria-labelledby="adv-ritual-heading">
      {!gate&&<div className="adv-ritual__stars" aria-hidden="true">{stillStars.map((star,index)=><i key={index} style={star}/>)}</div>}
      {activated&&<i className="adv-ritual__enter-ring" aria-hidden="true" onAnimationEnd={()=>setActivated(false)}/>}

      <h1 id="adv-ritual-heading" className="adv-ritual__sr-only">
        {worldName} / ZACK SHI
      </h1>

      <div className="adv-ritual__meta adv-sr-only" aria-hidden="true">
        <span className="adv-ritual__kicker">ZACK SHI / {isZh ? worldName : worldName.toUpperCase()}</span>
        <span className="adv-ritual__state">{copy.status}</span>
      </div>

      <div className="adv-ritual__loading-readout" data-loading-percent={percent}>
        <span>{copy.status}</span><strong>{percent}%</strong>
        <div className="adv-ritual__progress" role="progressbar" aria-label={isZh ? "场景加载" : "Scene loading"}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{transform: `scaleX(${percent / 100})`}}/>
        </div>
      </div>

      {gate && <div className="adv-ritual__gate" aria-busy={!hydrated || (!openingReady && !returning)}>
        <i className="adv-ritual__gate-light" aria-hidden="true"/>
        {hydrated && (openingReady || returning || onRetryOpening) && <div className="adv-ritual__gate-choices">
          {openingReady && <button type="button" className="adv-begin" onClick={()=>{setActivated(true);onGateEntry(false);}}>
            {isZh?"点击进入 · 开启声音":"Enter with sound"}
          </button>}
          {onRetryOpening && <button type="button" onClick={onRetryOpening}>
            {isZh?"重试开场":"Retry opening"}
          </button>}
          <div className="adv-ritual__gate-secondary">
            {openingReady && <button type="button" onClick={()=>{setActivated(true);onGateEntry(true);}}>
              {isZh?"静音进入":"Enter muted"}
            </button>}
            <button className="adv-ritual__orb" type="button" aria-label={returning ? copy.accessibleName : undefined}
              disabled={pendingEntry === "land"} onClick={event => onSkip(event.detail === 0)}>
              {pendingEntry === "land" ? (isZh ? "正在载入雨林" : "Loading the rainforest") : returning ? copy.continue : (isZh?"跳过序章":"Skip intro")}
            </button>
          </div>
        </div>}
        <nav>{directory}</nav>
      </div>}
      <span className="adv-ritual__loading adv-sr-only">{requested ? `${percent}% · ${copy.percent}` : " "}</span>
    </section>
  );
}
