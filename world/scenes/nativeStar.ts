import {createStarStage} from "./star-art/star-stage.js";
import {STAR_CSS, STAR_MARKUP} from "./star-art/assets";
import {withInterfaceIcons} from "./star-art/interface-icons";

import {HOME_HUD} from "./star-art/home-hud";
import type {WorldVariants} from "./variants";
import type {Landmark} from "../content";

export interface StarControls {
  enter(): void;
  setLoadProgress(progress: number): void;
  cue(kind: "hover" | "press" | "back"): void;
  startFinale(): void;
  setInstrument(open: boolean, origin?: {x: number; y: number; diameter: number}): void;
  pointInstrument(x: number, y: number): void;
  aimInstrument(angle: number): void;
  strikeInstrument(): void;
  flyTo(id: string): void;
  skipToLand(): void;
  setCovered(covered: boolean): void;
  setFinaleLayout(layout: {top: number; bottom: number}): void;
}

export interface StageSnapshot {
  state: string;
  journey: number;
  clock: number;
  breaks: number;
  exploreT: number;
  focusId: string | null;
  exploreTarget: number | null;
  found: string[];
  finaleTime: number;
  finaleWait: number;
  finaleDelivered: boolean;
  finaleEye: number[] | null;
  finaleLook: number[] | null;
  departure: Float32Array | null;
  dialVisible: boolean;
  covered: boolean;
  audioStarted: boolean;
  entered: boolean;
}

export interface StarMountOptions {
  requireEntry?: boolean;
  onLoadProgress?: (progress: number) => void;
  onReady?: () => void;
  resume?: StageSnapshot;
  onContextLost?: (state: StageSnapshot) => void;
  onContextRestored?: () => void;
  onRecovering?: (recovering: boolean) => void;
  variants?: WorldVariants;
  finaleSeen?: boolean;
  onFinaleReady?: () => void;
  onFinaleLeave?: () => void;
  onSecret?: (message: string) => void;
  found?: string[];
  landmarkNames?: Record<string, string>;
  onControls?: (controls: StarControls) => void;
  onInspect?: (id: Landmark["id"]) => void;
  onDiscover?: (id: Landmark["id"]) => void;
  onNearest?: (id: Landmark["id"] | null) => void;
  locale: string;
  onState: (state: string) => void;
  onFatal: () => void;
  skipIntro?: boolean;
  debug?: boolean;
}

export function mountStar(host: HTMLElement, options: StarMountOptions): () => void {
  const root = host.shadowRoot ?? host.attachShadow({mode:"open"});
  let cleanup: (() => void) | undefined;
  let snapshot: StageSnapshot | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  function start() {
    host.dataset.state = "idle";
    root.innerHTML = `<style>${STAR_CSS}${HOME_HUD}</style>${withInterfaceIcons(STAR_MARKUP)}`;
    const brand = root.querySelector(".identity div");
    if (brand) brand.textContent = "ZACK SHI";
    try {
      cleanup = createStarStage(root, {
        ...options, resume: snapshot,
        onContextLost: state => {
          snapshot = state;
          options.onRecovering?.(true);
          clearTimeout(timer);
          timer = setTimeout(() => { if (!disposed) options.onFatal(); }, 5000);
        },
        onContextRestored: () => {
          if (disposed) return;
          clearTimeout(timer);
          cleanup?.();
          start();
          options.onRecovering?.(false);
        },
      });
    } catch (error) {
      console.error("Could not start the world", error);
      options.onFatal();
    }
  }
  start();
  return () => { disposed = true; clearTimeout(timer); cleanup?.(); };
}
