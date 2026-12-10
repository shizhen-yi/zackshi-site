export type Tier = 0 | 1 | 2 | 3;

export interface QualitySettings {
  particles: number;
  particleBudget: number;
  dprCap: number;
  resolutionScale: number;
  bloom: boolean;
  bloomLevels: number;
  msaa: boolean;
  msaaSamples: 0 | 2 | 4;
  targetFps: 30 | 60;
}

// Must stay in lockstep with the uint permutation in star-stage.js. 997 is
// coprime with every power-of-two particle texture width used by the stage.
export const PARTICLE_SPREAD_STEP = 997;
// The trail budget is one segment per 128 world grains. An odd sampling step
// stays inside that drawn subset without locking trails to 2/8 texture columns.
export const TRAIL_SAMPLE_STEP = 127;
export function spreadParticleId(index: number, count: number): number {
  if (!Number.isInteger(index) || !Number.isInteger(count) || count <= 0) return 0;
  return (index * PARTICLE_SPREAD_STEP) % count;
}

// Tier 0 -> 3. Mobile starts at 1; desktop starts at 3 in renderer.ts.
// Native star-stage configuration. resolutionScale preserves the original
// raster budgets on a 1x display; dprCap never exceeds the original 1.5 cap.
const DESKTOP: readonly QualitySettings[] = [
  { particles: 32_768, particleBudget: 32_768, dprCap: 1, resolutionScale: .65, bloom: false, bloomLevels: 0, msaa: false, msaaSamples: 0, targetFps: 60 },
  { particles: 131_072, particleBudget: 131_072, dprCap: 1, resolutionScale: .76, bloom: true, bloomLevels: 2, msaa: false, msaaSamples: 0, targetFps: 60 },
  { particles: 262_144, particleBudget: 262_144, dprCap: 1.25, resolutionScale: .88, bloom: true, bloomLevels: 3, msaa: true, msaaSamples: 2, targetFps: 60 },
  { particles: 524_288, particleBudget: 524_288, dprCap: 1.5, resolutionScale: 1, bloom: true, bloomLevels: 5, msaa: true, msaaSamples: 4, targetFps: 60 },
];
const MOBILE: readonly QualitySettings[] = [
  { particles: 8_192, particleBudget: 8_192, dprCap: 1, resolutionScale: .8, bloom: false, bloomLevels: 0, msaa: false, msaaSamples: 0, targetFps: 30 },
  { particles: 16_384, particleBudget: 16_384, dprCap: 1, resolutionScale: 1, bloom: false, bloomLevels: 0, msaa: false, msaaSamples: 0, targetFps: 30 },
  { particles: 32_768, particleBudget: 32_768, dprCap: 1.25, resolutionScale: 1, bloom: true, bloomLevels: 3, msaa: false, msaaSamples: 0, targetFps: 30 },
  { particles: 65_536, particleBudget: 65_536, dprCap: 1.5, resolutionScale: 1, bloom: true, bloomLevels: 5, msaa: true, msaaSamples: 4, targetFps: 30 },
];

export function settingsFor(tier: Tier, isMobile: boolean): QualitySettings {
  return { ...(isMobile ? MOBILE : DESKTOP)[tier] };
}

export class QualityGovernor {
  private tier: Tier;
  private slow = 0;
  private fast = 0;
  private cooldown = 0;
  private recoveryBackoff = 0;
  private retryPenalty = 0;
  private upgradedSinceDowngrade = false;
  private stableFast = 0;

  private readonly slowThreshold: number;
  private readonly fastThreshold: number;

  constructor(start: Tier, targetFps: 30 | 60 = 60) {
    this.tier = start;
    this.slowThreshold = targetFps === 30 ? 38 : 20;
    this.fastThreshold = targetFps === 30 ? 29 : 18;
  }

  get currentTier(): Tier { return this.tier; }

  sample(frameMs: number): Tier {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return this.tier;
    const frameUnits = frameMs / (1000 / 60);
    this.recoveryBackoff = Math.max(0, this.recoveryBackoff - frameUnits);
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - frameUnits);
      return this.tier;
    }
    // Accumulate missed-frame evidence with a slow decay. Alternating 16/33ms
    // frames are sustained jank too; resetting to zero hid that common case.
    // Isolated stalls decay away. Recovery still needs 15s plus a cooldown.
    this.slow = frameMs > this.slowThreshold ? this.slow + Math.max(1, Math.min(frameMs, 250) / 30) : Math.max(0, this.slow - .02);
    this.fast = frameMs < this.fastThreshold ? this.fast + 1 : 0;
    // A recurring missed vsync every twenty frames is only ~57fps, but the
    // old debt/decay pair could hide it indefinitely. Respond within seconds
    // while a single even-250ms stall stays below the downgrade threshold.
    if (this.slow >= 15 && this.tier > 0) {
      this.tier = (this.tier - 1) as Tier;
      if (this.upgradedSinceDowngrade) {
        this.retryPenalty = Math.min(3, this.retryPenalty + 1);
        // A failed retry gets a longer, but bounded, recovery window. This
        // prevents a 15-second upgrade/downgrade loop without locking the
        // device to the lower tier forever.
        this.recoveryBackoff = Math.min(7_200, 1_800 * 2 ** (this.retryPenalty - 1));
        this.upgradedSinceDowngrade = false;
      }
      this.stableFast = 0;
    } else if (this.fast >= 900 && this.tier < 3) {
      if (this.recoveryBackoff > 0) return this.tier;
      this.tier = (this.tier + 1) as Tier;
      this.upgradedSinceDowngrade = true;
      this.stableFast = 0;
    } else {
      if (this.upgradedSinceDowngrade && this.fast > 0) {
        this.stableFast += 1;
        if (this.stableFast >= 1_800) {
          this.retryPenalty = Math.max(0, this.retryPenalty - 1);
          this.stableFast = 0;
        }
      }
      return this.tier;
    }
    this.slow = this.fast = 0;
    this.cooldown = 240;
    return this.tier;
  }
}
