import {describe, expect, it} from 'vitest';
import {createTransitionProfile} from '../../world/adventure/transition-profile';

const frame = (overrides: Partial<Parameters<ReturnType<typeof createTransitionProfile>['record']>[0]> = {}) => ({
  intervalMs: 16,
  updateMs: 2,
  renderMs: 5,
  mode: 'prologue',
  phase: 'name',
  progress: .2,
  reveal: 0,
  recording: false,
  ...overrides,
});

describe('bounded transition profile', () => {
  it('keeps interval and current render CPU separate and records phase changes', () => {
    let time = 100;
    const profile = createTransitionProfile({now: () => time});
    profile.record(frame({intervalMs: 140, updateMs: 3, renderMs: 7, shadowMs: 4, captureMs: 1}));
    time = 250;
    profile.record(frame({phase: 'transit', progress: .6, reveal: .4, intervalMs: 18, updateMs: 9, renderMs: 92, recording: true}));

    const snapshot = profile.snapshot();
    expect(snapshot.frames).toBe(2);
    expect(snapshot.phases.name).toEqual({frames: 1, maxIntervalMs: 140, maxUpdateMs: 3, maxRenderMs: 7, maxShadowMs: 4, maxCaptureMs: 1});
    expect(snapshot.phases.transit).toEqual({frames: 1, maxIntervalMs: 18, maxUpdateMs: 9, maxRenderMs: 92, maxShadowMs: 0, maxCaptureMs: 0});
    expect(snapshot.slowFrames).toHaveLength(2);
    expect(snapshot.slowFrames[0]).toMatchObject({intervalMs: 140, renderMs: 7});
    expect(snapshot.slowFrames[1]).toMatchObject({intervalMs: 18, renderMs: 92, shadowMs: 0, captureMs: 0, recording: true});
    expect(snapshot.phaseChanges).toEqual([
      {atMs: 100, from: null, to: 'name', mode: 'prologue'},
      {atMs: 250, from: 'name', to: 'transit', mode: 'prologue'},
    ]);
  });

  it('bounds slow-frame history and resets all rolling state', () => {
    let time = 0;
    const profile = createTransitionProfile({now: () => ++time});
    for (let index = 0; index < 70; index += 1) {
      profile.record(frame({phase: `phase-${index}`, intervalMs: 81, renderMs: index}));
    }
    const beforeReset = profile.snapshot();
    expect(beforeReset.frames).toBe(70);
    expect(beforeReset.slowFrames).toHaveLength(64);
    expect(beforeReset.slowFrames[0].phase).toBe('phase-6');
    expect(beforeReset.phaseChanges).toHaveLength(64);
    expect(beforeReset.phaseChanges[0].to).toBe('phase-6');

    profile.reset();
    expect(profile.snapshot()).toEqual({frames: 0, phases: {}, slowFrames: [], phaseChanges: []});
  });

  it('normalizes invalid durations and metadata without poisoning maxima', () => {
    const profile = createTransitionProfile({now: () => 1});
    profile.record(frame({intervalMs: Number.NaN, updateMs: -4, renderMs: Number.POSITIVE_INFINITY, progress: Number.NaN, reveal: Number.POSITIVE_INFINITY, phase: ''}));
    const snapshot = profile.snapshot();
    expect(snapshot.phases.unknown).toEqual({frames: 1, maxIntervalMs: 0, maxUpdateMs: 0, maxRenderMs: 0, maxShadowMs: 0, maxCaptureMs: 0});
    expect(snapshot.slowFrames).toEqual([]);
  });
});
