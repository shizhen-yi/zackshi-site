export type PerformanceSnapshot = {
  durationSeconds: number;
  frames: number;
  averageFps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  over33Ms: number;
  over50Ms: number;
};

export type PerformanceStatsOptions = {
  /** Number of accepted post-warmup frames retained in the rolling window. */
  maxFrames?: number;
  /** Continuous valid frame time required before recording begins. */
  warmupSeconds?: number;
};

const EMPTY: PerformanceSnapshot = {
  durationSeconds: 0,
  frames: 0,
  averageFps: 0,
  p50Ms: 0,
  p95Ms: 0,
  p99Ms: 0,
  maxMs: 0,
  over33Ms: 0,
  over50Ms: 0,
};

/**
 * Bounded frame-time statistics for a continuous play session.
 *
 * `record` accepts seconds, ignores only non-finite or non-positive values,
 * and does no sorting or allocation on the frame path. The first
 * `warmupSeconds` of valid time is discarded. Once full, the buffer contains
 * the most recent `maxFrames` accepted frame times (a rolling window).
 * `resetWarmup` starts a fresh continuous window and clears previous samples,
 * which is intended to be called when gameplay is paused or resumed.
 */
export class PerformanceStats {
  readonly maxFrames: number;
  readonly warmupSeconds: number;
  private readonly samples: Float64Array;
  private writeIndex = 0;
  private sampleCount = 0;
  private duration = 0;
  private warmupElapsed = 0;

  constructor(options: PerformanceStatsOptions = {}) {
    this.maxFrames = Math.max(1, Math.floor(options.maxFrames ?? 18_000));
    this.warmupSeconds = Math.max(0, options.warmupSeconds ?? 3);
    this.samples = new Float64Array(this.maxFrames);
  }

  record(deltaSeconds: number): boolean {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return false;
    if (this.warmupElapsed < this.warmupSeconds) {
      this.warmupElapsed += deltaSeconds;
      return false;
    }
    const milliseconds = deltaSeconds * 1000;
    if (this.sampleCount < this.maxFrames) {
      this.sampleCount += 1;
    } else {
      this.duration -= this.samples[this.writeIndex] / 1000;
    }
    this.samples[this.writeIndex] = milliseconds;
    this.duration += deltaSeconds;
    this.writeIndex = (this.writeIndex + 1) % this.maxFrames;
    return true;
  }

  /** Reset the continuous sampling clock and discard the old rolling window. */
  resetWarmup(): void {
    this.writeIndex = 0;
    this.sampleCount = 0;
    this.duration = 0;
    this.warmupElapsed = 0;
  }

  snapshot(): PerformanceSnapshot {
    if (this.sampleCount === 0 || this.duration <= 0) return { ...EMPTY };
    const sorted = Array.from(this.samples.subarray(0, this.sampleCount));
    sorted.sort((a, b) => a - b);
    // Nearest-rank percentiles keep p95/p99 conservative for small samples:
    // rank is ceil(p * n), converted to a zero-based index.
    const percentile = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))];
    let maxMs = 0, over33Ms = 0, over50Ms = 0;
    for (const milliseconds of sorted) {
      maxMs = Math.max(maxMs, milliseconds);
      if (milliseconds > 33) over33Ms += 1;
      if (milliseconds > 50) over50Ms += 1;
    }
    return {
      durationSeconds: this.duration,
      frames: this.sampleCount,
      averageFps: this.sampleCount / this.duration,
      p50Ms: percentile(.5),
      p95Ms: percentile(.95),
      p99Ms: percentile(.99),
      maxMs,
      over33Ms,
      over50Ms,
    };
  }
}

export function createPerformanceStats(options?: PerformanceStatsOptions): PerformanceStats {
  return new PerformanceStats(options);
}
