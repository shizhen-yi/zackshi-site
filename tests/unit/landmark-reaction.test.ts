import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {buildLegacyLandmarks, landmarkApproach} from '../../world/adventure/legacy-landmarks';
import {createLandmarkReactionState, LANDMARK_REACTION_DURATION, landmarkReactionPulse, updateLandmarkReactionState} from '../../world/adventure/landmark-reaction';

function stationInlay(parent:THREE.Group,id:string) {
  let signal:THREE.MeshStandardMaterial|undefined;
  parent.getObjectByName('Landmark_'+id)?.traverse(node=>{
    if(node instanceof THREE.Mesh && node.material.name===id+'_SignalInlay')signal=node.material;
  });
  if(!signal)throw new Error('Missing inlay for '+id);
  return signal;
}

describe('landmark wake-up pulse', () => {
  it('keeps the approach cue bounded to the authored arrival band', () => {
    expect(landmarkApproach(24)).toBe(0);
    expect(landmarkApproach(12)).toBe(0);
    expect(landmarkApproach(7.2)).toBe(1);
    expect(landmarkApproach(9.6)).toBeCloseTo(.5, 5);
    expect(landmarkApproach(Number.NaN)).toBe(0);
    expect(landmarkApproach(Infinity)).toBe(0);
  });

  it('rises quickly, decays smoothly, and is idle outside its window', () => {
    expect(landmarkReactionPulse(-.01)).toBe(0);
    expect(landmarkReactionPulse(0)).toBe(0);
    expect(landmarkReactionPulse(.18)).toBeGreaterThan(.8);
    expect(landmarkReactionPulse(1.1)).toBeGreaterThan(0);
    expect(landmarkReactionPulse(LANDMARK_REACTION_DURATION)).toBe(0);
    expect(landmarkReactionPulse(Infinity)).toBe(0);
  });

  it('does not replay saved discoveries, emits one edge pulse, and resets on restart', () => {
    const ids = ['painbomber', 'zhiji', 'virtualpad'] as const;
    const state = createLandmarkReactionState(ids);
    const saved = new Set<string>(['painbomber']);
    expect(updateLandmarkReactionState(state, saved, .016).get('painbomber')).toBe(0);
    expect(updateLandmarkReactionState(state, saved, .016).get('painbomber')).toBe(0);
    saved.add('zhiji');
    expect(updateLandmarkReactionState(state, saved, .016).get('zhiji')).toBeGreaterThan(0);
    expect(updateLandmarkReactionState(state, saved, .016).get('zhiji')).toBeGreaterThan(0);
    for (let i = 0; i < 30; i += 1) updateLandmarkReactionState(state, saved, .1);
    expect(state.ages.size).toBe(0);
    saved.clear();
    updateLandmarkReactionState(state, saved, .016);
    saved.add('zhiji');
    expect(updateLandmarkReactionState(state, saved, .016).get('zhiji')).toBeGreaterThan(0);
  });

  it('drives each signal inlay through archive, focus, and reply updates', () => {
    const canvas = {width: 0, height: 0, getContext: () => ({clearRect() {}, fillText() {}})};
    const previousDocument = (globalThis as {document?: unknown}).document;
    (globalThis as {document?: unknown}).document = {createElement: () => canvas};
    const parent = new THREE.Group();
    parent.userData.stoneMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    parent.userData.stoneNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    parent.userData.extraTextures = [];
    const landmarks = buildLegacyLandmarks(parent);
    const found = new Set<string>();
    landmarks.update(0, found);
    found.add('painbomber');
    landmarks.update(.1, found);
    const painSignal = stationInlay(parent,'painbomber');
    expect(painSignal.emissiveIntensity).toBeGreaterThan(0);
    found.clear();
    landmarks.update(.2, found);
    expect(painSignal.emissiveIntensity).toBeLessThan(1);

    landmarks.update(.3, found, 'zhiji');
    const archiveSignal = stationInlay(parent,'zhiji');
    expect(archiveSignal.emissiveIntensity).toBeGreaterThan(0);

    landmarks.update(.4, found, undefined, undefined, {target: 'virtualpad', strength: 1});
    const replySignal = stationInlay(parent,'virtualpad');
    expect(replySignal.emissiveIntensity).toBeGreaterThan(archiveSignal.emissiveIntensity);
    landmarks.dispose();
    (globalThis as {document?: unknown}).document = previousDocument;
  });

  it('prelights the near signal, fades it at distance, and drives three rings in opposing directions', () => {
    const canvas = {width: 0, height: 0, getContext: () => ({clearRect() {}, fillText() {}})};
    const previousDocument = (globalThis as {document?: unknown}).document;
    (globalThis as {document?: unknown}).document = {createElement: () => canvas};
    const parent = new THREE.Group();
    parent.userData.stoneMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    parent.userData.stoneNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    parent.userData.extraTextures = [];
    const landmarks = buildLegacyLandmarks(parent);
    const found = new Set<string>();
    const signalMaterial = stationInlay(parent,'virtualpad');
    landmarks.update(0, found);
    const coldIntensity = signalMaterial.emissiveIntensity;
    landmarks.update(.1, found, undefined, new THREE.Vector3(24, 0, 15));
    const nearIntensity = signalMaterial.emissiveIntensity;
    expect(nearIntensity).toBeGreaterThan(coldIntensity);
    expect(found).toEqual(new Set());
    landmarks.update(.2, found, undefined, new THREE.Vector3(80, 0, 80));
    expect(signalMaterial.emissiveIntensity).toBeLessThan(nearIntensity);

    const pain = parent.getObjectByName('Landmark_painbomber')!;
    const inner = pain.getObjectByName('PainbomberInnerRing')!;
    const middle = pain.getObjectByName('PainbomberMiddleRing')!;
    const outer = pain.getObjectByName('PainbomberOuterRing')!;
    const y0 = [inner, middle, outer].map(node => node.rotation.y);
    landmarks.update(.6, found);
    const y1 = [inner, middle, outer].map(node => node.rotation.y);
    const delta = y1.map((value, index) => {
      let d = value - y0[index];
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    });
    expect(delta.every(value => Math.abs(value) > 0)).toBe(true);
    expect(delta[0] * delta[1]).toBeLessThan(0);
    expect(delta[1] * delta[2]).toBeLessThan(0);
    landmarks.dispose();
    (globalThis as {document?: unknown}).document = previousDocument;
  });
});
