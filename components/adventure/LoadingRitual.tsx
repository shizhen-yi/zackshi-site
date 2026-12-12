import type {ReactNode} from "react";
import {AdventureIcon, StarwingMark} from "./AdventureIcons";
import {useTranslations} from "next-intl";
import {loadingPercent} from "./loading-readout";
import "./loading-ritual.css";

// Two layers of pinpoints keep the server-rendered sky light.
const starLayers = [160, 23].map((count,layer)=>Array.from({length:count},(_,i)=>{
  const x=((i+1)*61.8034+layer*8)%100, y=((i+1)*41.42136)%100;
  return `${x.toFixed(2)}vw ${y.toFixed(2)}vh ${layer?"4px 1px #ffda87":"0 #d3dbe4"}`;
}).join(","));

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
      data-entry={pendingEntry ?? undefined} aria-labelledby={gate?"adv-ritual-heading":undefined}>
      <div className="adv-ritual__stars" aria-hidden="true">{starLayers.map((boxShadow,index)=><i key={index} style={{boxShadow}}/>)}</div>
      <span className="adv-ritual__kicker adv-sr-only">ZACK SHI / {worldName.toUpperCase()}</span>

      <div className="adv-ritual__loading-readout" data-loading-percent={percent}>
        <span>{copy.status}</span><strong>{percent}%</strong>
        <div className="adv-ritual__progress" role="progressbar" aria-label={isZh ? "场景加载" : "Scene loading"}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{transform: `scaleX(${percent / 100})`}}/>
        </div>
      </div>

      {gate && <div className="adv-ritual__gate">
        <div className="adv-ritual__signature"><StarwingMark/>{worldName}</div>
        <div className="adv-ritual__name">
          <h1 id="adv-ritual-heading">ZACK SHI</h1>
          <p>{isZh ? "师贞祎　/　AI 产品经理" : "AI PRODUCT MANAGER"}</p>
        </div>
        <div className="adv-ritual__gate-choices" aria-busy={!hydrated || (!openingReady && !returning)}>
          {hydrated && (openingReady || returning || onRetryOpening) ? <>
            {openingReady && <button type="button" className="adv-begin" onClick={()=>onGateEntry(false)}
              aria-label={isZh?"点击进入 · 开启声音":"Enter with sound"}>
              <AdventureIcon name="sound-on"/>{isZh?"开启序章":"Begin prologue"}
              <svg viewBox="0 0 36 12" aria-hidden="true"><path d="M0 6h34L26 1m8 5-8 5" fill="none" stroke="currentColor"/></svg>
            </button>}
            {onRetryOpening && <button type="button" className="adv-begin" onClick={onRetryOpening}>
              {isZh?"重试开场":"Retry opening"}
            </button>}
            <div className="adv-ritual__gate-secondary">
              {openingReady && <button type="button" onClick={()=>onGateEntry(true)}>
                <AdventureIcon name="sound-off"/>{isZh?"静音进入":"Enter muted"}
              </button>}
              <button className="adv-ritual__orb" type="button" aria-label={returning ? copy.accessibleName : undefined}
                disabled={pendingEntry === "land"} onClick={event => onSkip(event.detail === 0)}>
                {pendingEntry === "land" ? (isZh ? "载入中…" : "Loading…") : returning ? copy.continue : (isZh?"跳过序章":"Skip intro")}
              </button>
            </div>
          </> : <span className="adv-ritual__waiting"><i className="adv-ritual__gate-light"/>{copy.status}</span>}
        </div>
        <nav>{directory}</nav>
      </div>}
      <span className="adv-ritual__loading adv-sr-only">{requested ? `${percent}% · ${copy.percent}` : " "}</span>
    </section>
  );
}
