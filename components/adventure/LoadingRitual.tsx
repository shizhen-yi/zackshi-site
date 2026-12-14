import type {ReactNode} from "react";
import {useTranslations} from "next-intl";
import {loadingPercent} from "./loading-readout";
import {AdventureIcon} from "./AdventureIcons";
import "./loading-ritual.css";

export interface LoadingRitualProps {
  directory: ReactNode;
  locale: "zh" | "en";
  departing: boolean;
  loading: number;
  ready: boolean;
  muted: boolean;
  onToggleMute: () => void;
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
  muted,
  onToggleMute,
  hydrated,
  openingReady,
  pendingEntry,
  returning,
  onRetryOpening,
  onSkip,
  onGateEntry,
}: LoadingRitualProps) {
  const isZh = locale === "zh";
  const worldName = useTranslations("world")("title");
  const complete = hydrated && ready && openingReady;
  const percent = loadingPercent(loading, complete);
  const soundLabel = muted ? (isZh ? "开启声音" : "Enable sound") : (isZh ? "静音" : "Mute");

  return (
    <section className="adv-ritual" inert={departing} aria-hidden={departing || undefined}
      data-enter-gate={!departing || undefined} data-hydrated={hydrated || undefined} data-departing={departing || undefined}
      data-loading-complete={complete || undefined} data-entry={pendingEntry ?? undefined}
      aria-labelledby="adv-ritual-heading">
      <h1 id="adv-ritual-heading" className="adv-ritual__sr-only">
        <span className="adv-ritual__kicker">ZACK SHI / {worldName.toUpperCase()}</span>
      </h1>
      {!departing && <>
        {!onRetryOpening && <div className="adv-ritual__loading-readout" data-loading-percent={percent} aria-hidden={complete || undefined}>
          <div className="adv-ritual__progress" role="progressbar" aria-label={isZh ? "场景加载" : "Scene loading"}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <i style={{transform: `scaleX(${percent / 100})`}}/>
          </div>
          <span>{percent}%</span>
        </div>}
        <div className="adv-ritual__gate">
          {(complete || onRetryOpening) && !pendingEntry && <div className="adv-ritual__gate-choices">
            <button type="button" className="adv-begin" onClick={onRetryOpening ?? (()=>onGateEntry(muted))}>
              {onRetryOpening ? (isZh ? "重试开场" : "Retry opening") : (isZh ? "开始" : "Start")}
            </button>
            {returning && ready && <button className="adv-ritual__orb" type="button"
              aria-label={isZh ? `继续探索${worldName}` : "Continue the expedition"}
              onClick={event=>onSkip(event.detail === 0)}>{isZh ? "继续探索" : "Continue"}</button>}
          </div>}
          {complete && !pendingEntry && <button type="button" className="adv-ritual__sound"
            aria-label={soundLabel} title={soundLabel} onClick={onToggleMute}>
            <AdventureIcon name={muted ? "sound-off" : "sound-on"}/>
          </button>}
          <nav>{directory}</nav>
        </div>
      </>}
    </section>
  );
}
