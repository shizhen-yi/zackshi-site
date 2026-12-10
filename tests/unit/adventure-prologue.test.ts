import {describe, expect, it} from 'vitest';
import {openingSummit, prologueCameraArc, prologueChargePhase, prologueFallProgress, prologueReleaseBeat, prologueReleaseLightBlend, prologueReveal, PROLOGUE_PHASES, rainforestArrivalCamera} from '../../world/adventure/prologue';
import {PROLOGUE_VERTEX} from '../../world/adventure/prologue-shaders';
import {introGripStrength} from '../../world/adventure/intro-timeline';

describe('shared-renderer prologue phase contract', () => {
  it('exposes the full name, transit and land lifecycle', () => {
    expect(PROLOGUE_PHASES).toEqual(['loading', 'idle', 'charging', 'charged', 'transit', 'finale', 'land']);
  });
  it('requires a full charge before the main transition', () => {
    expect(prologueChargePhase(0)).toBe('idle');
    expect(prologueChargePhase(.4)).toBe('charging');
    expect(prologueChargePhase(1)).toBe('charged');
  });
  it('keeps a tap distinct and grows the release pressure continuously up to full charge', () => {
    expect(introGripStrength(.12)).toBe(0);
    expect(introGripStrength(.121)).toBeLessThan(.002);
    const pressure = [.13,.21,.55,.92,1].map(introGripStrength);
    expect(pressure).toEqual([...pressure].sort((a,b)=>a-b));
    expect(pressure[0]).toBeGreaterThan(0);
    expect(pressure.at(-1)).toBe(1);
  });
  it('reveals the terrain during descent and reaches full brightness at landing', () => {
    expect(prologueReveal(.4)).toBe(0);
    expect(prologueReveal(.60)).toBe(0);
    expect(prologueReveal(.66)).toBe(0);
    expect(prologueReveal(.74)).toBeGreaterThan(0);
    expect(prologueFallProgress(.74, .14)).toBeLessThan(1);
    expect(prologueReveal(.80)).toBeGreaterThan(0);
    expect(prologueReveal(.80)).toBeLessThan(1);
    expect(prologueReveal(1)).toBe(1);
  });
  it('finishes every staggered particle at the terrain endpoint', () => {
    expect(prologueFallProgress(1, 0)).toBe(1);
    expect(prologueFallProgress(.82, .14)).toBe(1);
    expect(prologueFallProgress(.7, .3)).toBeLessThan(1);
  });
  it('raises the camera to the star field before settling', () => {
    expect(prologueCameraArc(.25).rise).toBeGreaterThan(0);
    expect(prologueCameraArc(.25).settle).toBe(0);
    expect(prologueCameraArc(.5).settle).toBeGreaterThan(0);
    expect(prologueCameraArc(.86).settle).toBeLessThan(.91);
    expect(prologueCameraArc(.90).settle).toBeLessThan(prologueCameraArc(.95).settle);
    expect(prologueCameraArc(.95).settle).toBeLessThan(1);
    expect(prologueCameraArc(1)).toEqual({rise: 1, settle: 1});
  });

  it('keeps the release pull and near filament continuous, and suppresses both under reduced motion', () => {
    const start = prologueReleaseBeat(0);
    expect(start).toEqual({pull: 0, open: 0, filament: 0});
    const early = prologueReleaseBeat(.01);
    const mid = prologueReleaseBeat(.08);
    const late = prologueReleaseBeat(.3);
    expect(early.pull).toBeGreaterThan(0);
    expect(mid.pull).toBeGreaterThan(early.pull);
    expect(mid.filament).toBeGreaterThan(0);
    expect(late.filament).toBe(0);
    expect(prologueReleaseBeat(.4)).toEqual(start);
    expect(prologueReleaseBeat(.01, true)).toEqual(start);
    expect(prologueReleaseBeat(.12, true)).toEqual(start);
  });

  it('crossfades charged optical energy into transit without a first-frame drop', () => {
    expect(prologueReleaseLightBlend(0)).toBe(1);
    expect(prologueReleaseLightBlend(.02)).toBeGreaterThan(prologueReleaseLightBlend(.06));
    expect(prologueReleaseLightBlend(.08)).toBe(0);
    expect(prologueReleaseLightBlend(.12)).toBe(0);
  });

  it('looks across the trees before the bank and settles at the walking camera', () => {
    const neutral = {canopy:0, water:0};
    expect(rainforestArrivalCamera(.62)).toEqual(neutral);
    expect(rainforestArrivalCamera(.79).canopy).toBeGreaterThan(.96);
    expect(rainforestArrivalCamera(.78).water).toBeLessThan(.08);
    expect(rainforestArrivalCamera(.86).water).toBeCloseTo(1);
    expect(rainforestArrivalCamera(.93).water).toBeLessThan(.4);
    expect(rainforestArrivalCamera(.98).water).toBeCloseTo(0);
    expect(rainforestArrivalCamera(1)).toEqual(neutral);
    expect(rainforestArrivalCamera(.885,true)).toEqual(neutral);
  });

  it('lands the signature on the highest visible sampled face inside the left-hand saddle', () => {
    const faces = new Float32Array(60);
    faces.set([-70, 60, -150], 0);
    faces.set([-64, 66, -130], 12);
    faces.set([80, 126, -140], 24);
    faces.set([-45, 90, -50], 36);
    faces.set([-100, 68, -240], 48);
    expect(openingSummit(faces).toArray()).toEqual([-64, 66, -130]);
  });

  it('keeps held-name rotation and drag wake inside the existing particle draw', () => {
    expect(PROLOGUE_VERTEX).toContain('uniform vec2 uDragVelocity;');
    expect(PROLOGUE_VERTEX).toContain('uniform float uDragEnergy;');
    expect(PROLOGUE_VERTEX).toContain('uniform float uHoldTime;');
    expect(PROLOGUE_VERTEX).toContain('float dragStreak=step(.84,hash(aSeed+97.));');
    expect(PROLOGUE_VERTEX).toContain('float dragLag=mix(.38,1.55,dragLane);');
  });
});
