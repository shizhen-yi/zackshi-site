import {describe, expect, it} from 'vitest';
import {PerformanceStats} from '../../world/adventure/performance';

describe('PerformanceStats', () => {
  it('warms up on valid seconds and ignores invalid input', () => {
    const stats = new PerformanceStats({warmupSeconds: 3, maxFrames: 10});
    expect(stats.record(Number.NaN)).toBe(false);
    expect(stats.record(0)).toBe(false);
    expect(stats.record(-.1)).toBe(false);
    expect(stats.record(2)).toBe(false);
    expect(stats.snapshot().frames).toBe(0);
    expect(stats.record(1)).toBe(false);
    expect(stats.record(.016)).toBe(true);
    expect(stats.snapshot().frames).toBe(1);
  });

  it('reports exact duration, fps, percentiles and long-frame counts', () => {
    const stats = new PerformanceStats({warmupSeconds: 0});
    [16, 20, 34, 60].forEach((ms) => stats.record(ms / 1000));
    expect(stats.snapshot()).toEqual({
      durationSeconds: .13,
      frames: 4,
      averageFps: 4 / .13,
      p50Ms: 20,
      p95Ms: 60,
      p99Ms: 60,
      maxMs: 60,
      over33Ms: 2,
      over50Ms: 1,
    });
  });

  it('keeps a rolling window of the newest frames, including real long frames', () => {
    const stats = new PerformanceStats({warmupSeconds: 0, maxFrames: 3});
    [10, 20, 100, 40].forEach((ms) => stats.record(ms / 1000));
    expect(stats.snapshot()).toEqual({
      durationSeconds: .16,
      frames: 3,
      averageFps: 3 / .16,
      p50Ms: 40,
      p95Ms: 100,
      p99Ms: 100,
      maxMs: 100,
      over33Ms: 2,
      over50Ms: 1,
    });
  });

  it('resets the warmup clock and clears the old window', () => {
    const stats = new PerformanceStats({warmupSeconds: 1});
    stats.record(1);
    stats.record(.02);
    expect(stats.snapshot().frames).toBe(1);
    stats.resetWarmup();
    expect(stats.snapshot().frames).toBe(0);
    stats.record(.5);
    expect(stats.snapshot().frames).toBe(0);
    stats.record(.5);
    expect(stats.snapshot().frames).toBe(0);
    stats.record(.02);
    expect(stats.snapshot().frames).toBe(1);
  });
});
