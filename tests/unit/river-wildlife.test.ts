import * as THREE from 'three';
import {expect, test} from 'vitest';
import {buildBankSkippers, buildRiverSwifts} from '../../world/adventure/river-wildlife';
import {createSpringFish} from '../../world/adventure/spring-fish';
import {createCanopyGrazers} from '../../world/adventure/canopy-grazer';
import {CANOPY_SPRINGS, RIVER_FORKS} from '../../world/adventure/terrain';

function pose(mesh: THREE.InstancedMesh, index: number) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  return new THREE.Vector3().setFromMatrixPosition(matrix);
}

test('every wildlife vertex has a matching colour and normal before instanced drawing', () => {
  const scene = new THREE.Group(), clock = {value: 0};
  buildRiverSwifts(scene, clock);
  buildBankSkippers(scene, () => 0);
  createCanopyGrazers(scene, () => 0);
  scene.add(createSpringFish(clock, [], () => -1).root);
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const {position, color, normal} = object.geometry.attributes;
    expect(color.count, object.name).toBe(position.count);
    expect(normal.count, object.name).toBe(position.count);
    object.geometry.dispose();
  });
});

test('a close walker changes only the local low flock, after the landing', () => {
  const group = new THREE.Group(), reference = new THREE.Group();
  const update = buildRiverSwifts(group, {value: 0});
  const referenceUpdate = buildRiverSwifts(reference, {value: 0});
  const flock = group.children[0] as THREE.InstancedMesh;
  const defaultFlock = reference.children[0] as THREE.InstancedMesh;
  const bank = RIVER_FORKS[1](.901);
  const visitor = new THREE.Vector3(bank.x + bank.width, 0, bank.z);

  update(0, .55, 1 / 60, visitor);
  referenceUpdate(0, .55, 1 / 60);
  expect(flock.instanceMatrix.array).toEqual(defaultFlock.instanceMatrix.array);
  for (let frame = 1; frame <= 60; frame++) {
    update(frame / 60, 1, 1 / 60, visitor);
    referenceUpdate(frame / 60, 1, 1 / 60);
  }
  expect(pose(flock, 0).y - pose(defaultFlock, 0).y).toBeGreaterThan(2.9);
  expect(flock.instanceMatrix.array.slice(9 * 16)).toEqual(defaultFlock.instanceMatrix.array.slice(9 * 16));
  expect(flock.geometry.getAttribute('aSwiftEffort').getX(0)).toBeGreaterThan(.8);
  for (let frame = 61; frame <= 480; frame++) {
    update(frame / 60, 1, 1 / 60);
    referenceUpdate(frame / 60, 1, 1 / 60);
  }
  expect(pose(flock, 0).distanceTo(pose(defaultFlock, 0))).toBeLessThan(.01);
});

test('local bank skippers make a bounded hop and settle when the walker stays nearby', () => {
  const group = new THREE.Group();
  const update = buildBankSkippers(group, () => 0);
  const animals = group.children[0] as THREE.InstancedMesh;
  expect(animals.count).toBe(CANOPY_SPRINGS.length * 3 + 4);
  const index = CANOPY_SPRINGS.length * 3;
  update(0, 1 / 60);
  const first = pose(animals, index);
  const visitor = first.clone().add(new THREE.Vector3(-.5, 0, .12));
  let peak = 0, latePeak = 0, tuckedAfterLanding = false;
  const legs = animals.geometry.getAttribute("aJump");
  for (let frame = 1; frame <= 200; frame++) {
    update(frame / 60, 1 / 60, visitor);
    const height = pose(animals, index).y;
    if (height > .6) expect(legs.getX(index)).toBeGreaterThan(.98);
    if (peak > .55 && height < .001) {
      expect(legs.getX(index)).toBeCloseTo(0);
      tuckedAfterLanding = true;
    }
    if (frame <= 65) peak = Math.max(peak, height);
    else latePeak = Math.max(latePeak, height);
  }
  expect(peak).toBeGreaterThan(.55);
  expect(tuckedAfterLanding).toBe(true);
  expect(peak).toBeLessThan(.62);
  expect(latePeak).toBeLessThan(.31);
  expect(pose(animals, index).distanceTo(first)).toBeGreaterThan(.25);
});
