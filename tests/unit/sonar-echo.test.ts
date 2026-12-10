import {describe, expect, it} from 'vitest';
import {advanceSonarEcho, createSonarEcho, resetSonarEcho, scheduleSonarEcho, sonarEchoOpacity, sonarEchoRadius} from '../../world/adventure/sonar-echo';

describe('delayed sonar answer', () => {
  it('waits one beat, fires once, and fades its independent ring', () => {
    const state = createSonarEcho();
    scheduleSonarEcho(state, 8, -3, .5);
    expect(state.pendingSeconds).toBeGreaterThan(0);
    expect(advanceSonarEcho(state, .48)).toBe(false);
    expect(state.age).toBe(Infinity);
    expect(advanceSonarEcho(state, .03)).toBe(true);
    expect(state.centerX).toBe(8);
    expect(state.centerZ).toBe(-3);
    expect(sonarEchoRadius(state)).toBeCloseTo(19.8);
    expect(sonarEchoOpacity(state)).toBeCloseTo(.36);
    expect(advanceSonarEcho(state, 1)).toBe(false);
    expect(sonarEchoRadius(state)).toBeCloseTo(7.8);
    expect(advanceSonarEcho(state, 2)).toBe(false);
    expect(state.pendingSeconds).toBeLessThan(0);
  });

  it('freezes when not advanced and reset cancels pending or active answers', () => {
    const state = createSonarEcho();
    scheduleSonarEcho(state, 1, 2, .5);
    expect(state.pendingSeconds).toBe(.5);
    expect(state.pendingSeconds).toBeGreaterThan(0);
    resetSonarEcho(state);
    expect(state.pendingSeconds).toBeLessThan(0);
    expect(advanceSonarEcho(state, .5)).toBe(false);
    scheduleSonarEcho(state, -4, 6, 0);
    expect(advanceSonarEcho(state, 0)).toBe(true);
    resetSonarEcho(state);
    expect(sonarEchoRadius(state)).toBe(0);
  });

  it('replaces a pending answer when a continuous sequence completes', () => {
    const state = createSonarEcho();
    scheduleSonarEcho(state, 1, 1, 1);
    scheduleSonarEcho(state, 9, -2, .2);
    expect(advanceSonarEcho(state, .2)).toBe(true);
    expect(state.centerX).toBe(9);
    expect(state.centerZ).toBe(-2);
  });
});
