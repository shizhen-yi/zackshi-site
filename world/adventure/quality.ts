export type QualityMode = 'auto' | 'high' | 'smooth' | 'low';

export function usesHighQuality(mode: QualityMode) {
  return mode === 'high' || mode === 'smooth';
}

export function isQualityMode(value: unknown): value is QualityMode {
  return value === 'auto' || value === 'high' || value === 'smooth' || value === 'low';
}
export type QualityState = { ratio: number; slowSeconds: number; fastSeconds: number; particleScale: number; particleSlowSeconds: number; particleFastSeconds: number };

/**
 * Maps the independent particle quality scale to a reversible draw budget.
 * The buffer remains full-sized and ordered; only the prefix sent to GL changes.
 */
export function prologueParticleBudget(capacity: number, scale: number, mode: QualityMode): number {
  const total = Math.max(1, Math.floor(capacity));
  const floor = Math.max(1, Math.floor(total * .25));
  if (usesHighQuality(mode)) return total;
  if (mode === 'low') return Math.max(floor, Math.floor(total * .5));
  return Math.max(floor, Math.min(total, Math.round(total * Math.min(1, Math.max(.25, scale)))));
}

/** Hysteresis keeps a busy moment from repeatedly changing image sharpness. */
export function sampleQuality(state: QualityState, fps: number, seconds: number, ceiling: number): QualityState {
  let {ratio, slowSeconds, fastSeconds, particleScale, particleSlowSeconds, particleFastSeconds} = state;
  if (!Number.isFinite(fps) || seconds <= 0) return state;
  // A sustained 50–54fps plateau is still below the 60fps exploration target.
  // The previous 50fps threshold left Auto stuck there indefinitely. Keep the
  // five-second grace period and native-resolution floor.
  slowSeconds = fps < 55 ? slowSeconds + seconds : 0;
  fastSeconds = fps > 57 ? fastSeconds + seconds : 0;
  particleSlowSeconds = fps < 50 ? particleSlowSeconds + seconds : 0;
  particleFastSeconds = fps > 57 ? particleFastSeconds + seconds : 0;
  const floor = Math.min(1, ceiling);
  if (slowSeconds >= 5 && ratio > floor) {
    // Pixel work scales with area. A struggling Retina display can shed the
    // excess pixels after one measured interval instead of three more stalls.
    const targetRatio = ratio * Math.sqrt(Math.max(0, fps) / 60);
    ratio = Math.max(floor, Math.min(ratio - .15, targetRatio));
    slowSeconds = 0;
    fastSeconds = 0;
  } else if (fastSeconds >= 18 && ratio < ceiling) {
    ratio = Math.min(ceiling, ratio + .1); slowSeconds = 0; fastSeconds = 0;
  }
  if (particleSlowSeconds >= 5 && particleScale > .25) {
    particleScale = Math.max(.25, particleScale - .25); particleSlowSeconds = 0; particleFastSeconds = 0;
  } else if (particleFastSeconds >= 18 && particleScale < 1) {
    particleScale = Math.min(1, particleScale + .25); particleSlowSeconds = 0; particleFastSeconds = 0;
  }
  return {ratio, slowSeconds, fastSeconds, particleScale, particleSlowSeconds, particleFastSeconds};
}
