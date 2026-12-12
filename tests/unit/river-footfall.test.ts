import * as THREE from 'three';
import {expect, test} from 'vitest';
import {buildMountainWater} from '../../world/adventure/mountain-water';
import {buildMountainGeometry} from '../../world/adventure/distant-mountains';
import {MOUNTAIN_STREAMS, RIVER_FORKS, WORLD_RADIUS} from '../../world/adventure/terrain';

test('both rendered river ribbons register a planted toe and reject dry edges and raised steps', () => {
  const ground = new THREE.PlaneGeometry(360, 360, 24, 24).rotateX(-Math.PI / 2);
  const rivers = buildMountainWater(ground, {value: 0}, () => 0);
  const toe = new THREE.Vector3();

  for (const [index, course] of RIVER_FORKS.entries()) {
    const reach = course(index === 0 ? .96 : .905);
    expect(Math.hypot(reach.x, reach.z)).toBeLessThan(WORLD_RADIUS - .34);
    expect(rivers.footfall(toe.set(reach.x, .06, reach.z), 1)).toBe(true);
    expect(rivers.footfall(toe.set(reach.x, 1, reach.z), 2)).toBe(false);
    expect(rivers.footfall(toe.set(reach.x + reach.width + .2, .06, reach.z), 3)).toBe(false);

    const mouth = course(1);
    expect(rivers.footfall(toe.set(mouth.x, .06, mouth.z), 4)).toBe(false);
  }
});

test('each mountain stream descends and the main cascades meet the valley forks', () => {
  const water = buildMountainWater(buildMountainGeometry(), {value:0}, () => 0);
  const stream = water.root.getObjectByName('MountainStreams') as THREE.Mesh;
  const {position,uv} = stream.geometry.attributes;
  let count=0, previous=Infinity;
  for (let i=0; i<position.count; i++) {
    if (uv.getX(i)!==.5) continue;
    if (uv.getY(i)===0) previous=Infinity;
    expect(position.getY(i)).toBeLessThan(previous);
    previous=position.getY(i);
    if (uv.getY(i)!==1) continue;
    const mouth=RIVER_FORKS.find(fork=>fork(0).z===position.getZ(i));
    if (count<2) expect(mouth?.(0).x).toBeCloseTo(position.getX(i),4);
    count++;
  }
  expect(count).toBe(MOUNTAIN_STREAMS.length);
});
