import {describe, expect, it, vi} from 'vitest';
import type {AdventureFrame} from '../../world/adventure/types';
import {adventureFrameChanged, createAdventureFrameNotifier} from '../../world/adventure/frame-notification';

const base: AdventureFrame = {x: 1, z: 2, heading: 0, nearest: null, journey: null, distance: 99, moving: false, mode: 'explore', fps: 60};

describe('Adventure frame notification dedupe', () => {
  it('ignores debug-only fps changes while retaining real state changes', () => {
    expect(adventureFrameChanged(undefined, base)).toBe(true);
    expect(adventureFrameChanged({...base}, {...base, fps: 47})).toBe(false);
    expect(adventureFrameChanged({...base}, {...base, x: 1.001})).toBe(true);
    expect(adventureFrameChanged({...base}, {...base, z: 2.001})).toBe(true);
    expect(adventureFrameChanged({...base}, {...base, heading: Math.PI})).toBe(true);
  });

  it('does not lose heading changes across the wrap boundary', () => {
    expect(adventureFrameChanged({...base, heading: Math.PI * 2 - .01}, {...base, heading: .01})).toBe(true);
  });

  it('notifies nearest, distance, mode, and movement start/end changes', () => {
    expect(adventureFrameChanged({...base}, {...base, nearest: 'virtualpad', distance: 8})).toBe(true);
    expect(adventureFrameChanged({...base, moving: false}, {...base, moving: true})).toBe(true);
    expect(adventureFrameChanged({...base, moving: true}, {...base, moving: false})).toBe(true);
    expect(adventureFrameChanged({...base}, {...base, mode: 'finale'})).toBe(true);
  });

  it('reports departure, changing destination and arrival even with a stationary player', () => {
    const onFrame = vi.fn();
    const notifier = createAdventureFrameNotifier(onFrame);
    for (const journey of [null, 'zhiji', 'zhiji', 'beacon', null] as const) notifier.notify({...base, journey});
    expect(onFrame.mock.calls.map(([frame]) => frame.journey)).toEqual([null, 'zhiji', 'beacon', null]);
  });
  it('emits the original frame only on visible changes and supports reset', () => {
    const onFrame = vi.fn();
    const notifier = createAdventureFrameNotifier(onFrame);
    expect(notifier.notify(base)).toBe(true);
    expect(notifier.notify({...base, fps: 42})).toBe(false);
    expect(notifier.notify({...base, distance: 7, fps: 42})).toBe(true);
    expect(onFrame).toHaveBeenLastCalledWith({...base, distance: 7, fps: 42});
    notifier.reset();
    expect(notifier.notify({...base, fps: 30})).toBe(true);
    expect(onFrame).toHaveBeenCalledTimes(3);
  });
});
