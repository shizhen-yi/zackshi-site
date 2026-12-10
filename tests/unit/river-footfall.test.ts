import * as THREE from 'three';
import {expect, test} from 'vitest';
import {buildMountainWater} from '../../world/adventure/mountain-water';
import {RIVER_FORKS, WORLD_RADIUS} from '../../world/adventure/terrain';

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
