import {useCallback, useEffect, useRef, type ReactNode} from "react";
import Image from "next/image";
import {AdventureIcon, StarwingMark} from "./AdventureIcons";
import {useTranslations} from "next-intl";
import {loadingPercent} from "./loading-readout";
import "./loading-ritual.css";

const stillStars = Array.from({length:116},(_,index)=>{
  const turn = (index+1)*2.39996323;
  const radius = Math.sqrt((index+.5)/116);
  const light = (Math.sin(index*45.1)+1)*.5;
  return {left: (50 + Math.cos(turn)*radius*69).toFixed(2) + "%", top: (50 + Math.sin(turn)*radius*69).toFixed(2) + "%",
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
  onWarmEntry: () => void;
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
  onWarmEntry,
}: LoadingRitualProps) {
  const warmTimer = useRef<number | undefined>(undefined);
  const cancelWarmEntry = useCallback(() => {
    window.clearTimeout(warmTimer.current);
    warmTimer.current = undefined;
  }, []);
  useEffect(() => cancelWarmEntry, [cancelWarmEntry, departing, requested]);

  const warmAfterPause = () => {
    if (!hydrated || requested || departing || warmTimer.current !== undefined
        || !matchMedia("(min-width: 700px) and (pointer: fine)").matches) return;
    warmTimer.current = window.setTimeout(() => {
      warmTimer.current = undefined;
      onWarmEntry();
    }, 150);
  };
  const warmEntryEvents = {
    onPointerEnter: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.pointerType === "mouse") warmAfterPause();
    },
    onPointerLeave: cancelWarmEntry,
    onPointerDownCapture: cancelWarmEntry,
    onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
      if (event.currentTarget.matches(":focus-visible")) warmAfterPause();
    },
    onBlur: cancelWarmEntry,
  };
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
      {!gate&&<div className="adv-ritual__stars" aria-hidden="true">{stillStars.map((star,index)=><i key={index} style={star}/>)}</div>}
      {gate && <>
        <Image className="adv-ritual__art" src="/images/adventure/starwing-valley.webp" alt="" fill unoptimized preload />
        <div className="adv-ritual__shade" aria-hidden="true"/>
        <div className="adv-ritual__motes" aria-hidden="true">
          {stillStars.slice(0,17).map(({left,top},i)=><i key={i} style={{left,top,animationDelay:`-${(i*.83).toFixed(2)}s`}}/>)}
        </div>
      </>}
      <span className="adv-ritual__kicker adv-sr-only">ZACK SHI / {worldName.toUpperCase()}</span>

      <div className="adv-ritual__loading-readout" data-loading-percent={percent}>
        <span>{copy.status}</span><strong>{percent}%</strong>
        <div className="adv-ritual__progress" role="progressbar" aria-label={isZh ? "场景加载" : "Scene loading"}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{transform: `scaleX(${percent / 100})`}}/>
        </div>
      </div>

      {gate && <div className="adv-ritual__gate">
        <div className="adv-ritual__signature"><StarwingMark/>ZACK SHI</div>
        <h1 id="adv-ritual-heading">{isZh ? worldName : <>Emerald<br/>Star Valley</>}</h1>
        <p>{isZh ? "师贞祎　/　AI 产品经理" : "AI Product Manager　/　Portfolio"}</p>
        <div className="adv-ritual__gate-choices" aria-busy={!hydrated || (!openingReady && !returning)}>
          {hydrated && (openingReady || returning || onRetryOpening) ? <>
            {openingReady && <button type="button" className="adv-begin" onClick={()=>onGateEntry(false)}
              aria-label={isZh?"点击进入 · 开启声音":"Enter with sound"}>
              <AdventureIcon name="sound-on"/>{isZh?"启程探索":"Begin journey"}
              <svg viewBox="0 0 36 12" aria-hidden="true"><path d="M0 6h34L26 1m8 5-8 5" fill="none" stroke="currentColor"/></svg>
            </button>}
            {onRetryOpening && <button type="button" className="adv-begin" onClick={onRetryOpening}>
              {isZh?"重试开场":"Retry opening"}
            </button>}
            <div className="adv-ritual__gate-secondary">
              {openingReady && <button type="button" onClick={()=>onGateEntry(true)}>
                <AdventureIcon name="sound-off"/>{isZh?"静音进入":"Enter muted"}
              </button>}
              <button className="adv-ritual__orb" type="button" aria-label={returning ? copy.accessibleName : undefined} {...warmEntryEvents}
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
