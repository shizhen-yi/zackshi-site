export const INTRO_TIMING = {
  riser: .20,
  audioLeadAllowance: .32,
  warpStart: .80,
  warpVacuum: 1.35,
  warpExit: 1.40,
  flybyDuration: 1.80,
  flybySoundLead: .15,
  firstLetter: 2.02,
  letterSpacing: .12,
  letterImpact: .49,
  letterReveal: .60,
  letterCount: 7,
  shimmer: 3.65,
  shimmerDuration: .80,
  reducedReveal: .60,
  chargeDuration: 1.5,
} as const;

export const INTRO_WORD_FINISHED = INTRO_TIMING.firstLetter +
  (INTRO_TIMING.letterCount-1)*INTRO_TIMING.letterSpacing + INTRO_TIMING.letterReveal;

export const INTRO_TRANSIT = {
  duration: 12,
  ribbons: .077,
  ridge: .47,
  arch: .56+.115*.5+.028,
  rainforest: .739,
  land: 1,
  crossfadeSeconds: 2.5,
} as const;

export type IntroCue =
  | {kind:'enter'|'riser'|'warp-vacuum'|'warp-exit'|'flyby'}
  | {kind:'word-chord'|'highlight'|'ribbon-flight'|'ridge-chord'|'rainforest'}
  | {kind:'charge-cancel'; vent?:{strength:number;pan:number}}
  | {kind:'release-impact'}
  | {kind:'release'; reducedMotion:boolean}
  | {kind:'metal-note'; letter:number; velocity:number; pan:number; sweep:boolean}
  | {kind:'forge'; letter:number};

export function introGripStrength(charge: number) {
  const pressure = Math.min(1,Math.max(0,(charge-.12)/.88));
  return pressure * (.80 + .20 * pressure);
}

export const RELEASE_TIMING = {
  vacuum: .04,
  slowStart: .08,
  slowEnd: .45,
  normalSpeed: .75,
  waveEnd: .70,
  handoffStart: .80,
  handoffEnd: 1.36,
} as const;

export function releaseFlightTime(seconds: number, reducedMotion: boolean) {
  if (reducedMotion) return seconds;
  const {vacuum, slowStart, slowEnd, normalSpeed} = RELEASE_TIMING;
  const normal = Math.max(0,Math.min(seconds,slowStart)-vacuum);
  const slowed = .15*Math.max(0,Math.min(seconds,slowEnd)-slowStart);
  const recovery = Math.max(0,Math.min(seconds,normalSpeed)-slowEnd);
  const span = normalSpeed-slowEnd;
  // Integrate an exponential velocity ramp, so the result is independent of frame rate.
  const growth = 8/span;
  const acceleration = .85*(Math.expm1(growth*recovery)/growth-recovery)/Math.expm1(8);
  return normal+slowed+.15*recovery+acceleration+Math.max(0,seconds-normalSpeed);
}

export function introTransitPace(progress:number,mobile:boolean) {
  const ease=(time:number)=>{
    const t=Math.min(1,Math.max(0,time));
    return t*t*t*(t*(t*6-15)+10);
  };
  const stride=ease((progress-.11)/.16)*(1-ease((progress-.62)/.22));
  return mobile ? 1 : 1+.95*stride;
}

export function introShimmerPan(age:number) {
  return -.68+1.36*Math.min(1,Math.max(0,(age-INTRO_TIMING.shimmer)/INTRO_TIMING.shimmerDuration));
}
