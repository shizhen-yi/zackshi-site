import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {createReturnBeacon} from '../../world/adventure/return-beacon';
import {createReturnBroadcast} from '../../world/adventure/return-broadcast';

describe('the three project lights on the return beacon', () => {
  it.each([
    ['virtualpad', 'painbomber', 'zhiji'],
    ['zhiji', 'virtualpad', 'painbomber'],
  ])('lights %s first and keeps the main lantern off until transmission', (...order) => {
    const parent = new THREE.Group();
    parent.userData.stoneMap = new THREE.Texture();
    parent.userData.stoneNormal = new THREE.Texture();
    parent.userData.extraTextures = [];
    const beacon = createReturnBeacon(parent);
    const found = new Set<string>();
    const settle = (transmitted=false) => {
      for (let frame = 0; frame < 120; frame++) beacon.update(frame / 60, 1 / 60, found, transmitted);
    };
    const glows = order.map(id => {
      const holder = beacon.group.getObjectByName('BeaconWitness_' + id)!;
      return (holder.children[1] as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>).material;
    });

    for (let count = 0; count <= 3; count++) {
      if (count) found.add(order[count - 1]);
      settle();
      expect(glows.map(material => material.emissiveIntensity > 1)).toEqual(order.map(id => found.has(id)));
      expect(beacon.spill.intensity).toBeCloseTo(6);
      expect(beacon.group.userData.returnLit).toBe(false);
    }
    settle(true);
    expect(beacon.spill.intensity).toBeGreaterThan(170);
    expect(beacon.group.userData.returnLit).toBe(true);
    expect(beacon.pulseWitness('virtualpad')?.toArray().every(Number.isFinite)).toBe(true);
    beacon.update(2.1, .1, found, true);
    expect(glows.map(material => material.emissiveIntensity > 4)).toEqual(order.map(id => id === 'virtualpad'));
    expect(beacon.spill.intensity).toBeGreaterThan(190);
    settle(true);
    expect(glows.every(material => material.emissiveIntensity < 2)).toBe(true);
    found.clear();
    settle(true);
    expect(glows.every(material => material.emissiveIntensity < .03)).toBe(true);
    expect(beacon.spill.intensity).toBeLessThan(6.1);
  });
});

it('sends light from the beacon and clears both the ribbon and ground wave', () => {
  const signal=createReturnBroadcast();
  const advance=(frames:number)=>{for(let i=0;i<frames;i++)signal.update(.05);};
  expect(signal.ribbon.visible).toBe(false);
  signal.send(); advance(16);
  expect(signal.ribbon.visible).toBe(true);
  expect(signal.wave.value.x).toBeCloseTo(12.35);
  expect(signal.wave.value.y).toBeCloseTo(1);
  advance(49);
  expect(signal.wave.value.x).toBeGreaterThan(56);
  expect(signal.ribbon.visible).toBe(false);
  advance(48);
  expect(signal.wave.value.toArray()).toEqual([0,0]);
  signal.send(); advance(16);
  signal.clear(); advance(14);
  expect(signal.ribbon.visible).toBe(false);
  expect(signal.wave.value.toArray()).toEqual([0,0]);
});
