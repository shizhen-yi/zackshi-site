import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {ARCH_FOUNDATION_HALF_DEPTH, ARCH_FOUNDATION_HALF_WIDTH, ARCH_HEIGHT, ARCH_GROUP_SCALE, ARCH_PILLAR_HALF_SPAN, ARCH_PILLAR_RADIUS, ARCH_PLACEMENTS, architecturalBaseY, architecturalFootPositions, architecturalPillarColliders, architecturalFoundationColliders, findArchitecturalLayoutConflicts} from '../../world/adventure/architectural-layout';
import {stepLocomotion, LOCOMOTION_CONSTANTS} from '../../world/adventure/locomotion';
import {PLACES, terrainHeight} from '../../world/adventure/terrain';
import {TRAIL_ROUTES, trailCurve} from '../../world/adventure/stone-trails';
import {buildArchDetails} from '../../world/adventure/arch-details';

const routes = TRAIL_ROUTES.map(route => trailCurve(route).getSpacedPoints(150).map(point => [point.x, point.z] as const));
const keepouts = PLACES.flatMap(place => [
  {id: place.id, x: place.x, z: place.z, radius: place.radius},
  ...(place.id === 'beacon' ? [] : [{id: `${place.id}-landing`, x: place.x, z: place.z + 6.5, radius: 1.42}]),
]);

describe('architectural layout', () => {
  it('uses the authored placements and keeps both feet away from routes and landmarks', () => {
    expect(findArchitecturalLayoutConflicts(ARCH_PLACEMENTS, {routes, keepouts})).toEqual([]);
  });

  it('keeps the positive-Y rotation foot formula stable', () => {
    const [left, right] = architecturalFootPositions({x: 0, z: 0, rotation: Math.PI / 2, scale: .5});
    expect(left.x).toBeCloseTo(0); expect(left.z).toBeCloseTo(ARCH_PILLAR_HALF_SPAN * .5 * ARCH_GROUP_SCALE);
    expect(right.x).toBeCloseTo(0); expect(right.z).toBeCloseTo(-ARCH_PILLAR_HALF_SPAN * .5 * ARCH_GROUP_SCALE);
  });

  it('uses the highest sampled foundation point for one shared group base', () => {
    const placement = {x: 0, z: 0, rotation: 0};
    const baseY = architecturalBaseY(placement, (x, z) => x + z);
    expect(baseY).toBeCloseTo(3.7 * ARCH_GROUP_SCALE + 1.125 * ARCH_GROUP_SCALE + .95 * ARCH_GROUP_SCALE + .03);
    const colliders = architecturalPillarColliders(placement, (x, z) => x + z);
    expect(colliders).toHaveLength(2);
    expect(colliders[0].height).toBeCloseTo(colliders[1].height);
    expect(colliders[0].height - colliders[0].baseY).toBeCloseTo(ARCH_HEIGHT * ARCH_GROUP_SCALE);
    expect(colliders[0].r).toBeCloseTo(ARCH_PILLAR_RADIUS * ARCH_GROUP_SCALE);
  });

  it('scales the full footing and collider envelope together', () => {
    const placement = {x: 2, z: -3, rotation: .35, scale: .62};
    const scaled = architecturalFootPositions(placement);
    const unscaled = architecturalFootPositions({...placement, scale: 1});
    expect(Math.hypot(scaled[0].x - placement.x, scaled[0].z - placement.z)).toBeCloseTo(ARCH_PILLAR_HALF_SPAN * .62 * ARCH_GROUP_SCALE);
    const colliders = architecturalPillarColliders(placement, () => 0);
    const foundations = architecturalFoundationColliders(placement, () => 0);
    expect(colliders[0].r).toBeCloseTo(ARCH_PILLAR_RADIUS * .62 * ARCH_GROUP_SCALE);
    expect(colliders[0].height).toBeCloseTo(ARCH_HEIGHT * .62 * ARCH_GROUP_SCALE + .03);
    expect(foundations[0].r).toBeCloseTo(Math.hypot(ARCH_FOUNDATION_HALF_WIDTH, ARCH_FOUNDATION_HALF_DEPTH) * .62 * ARCH_GROUP_SCALE);
    expect(unscaled[0].x).not.toBeCloseTo(scaled[0].x);
  });

  it('scales merged arch details while leaving the default placement unchanged', () => {
    const parent = new THREE.Group();
    const small = buildArchDetails(parent, [{x: 0, y: 0, z: 0, scale: .5}]);
    const normal = buildArchDetails(parent, [{x: 20, y: 0, z: 0}]);
    const bounds = (group: THREE.Group) => {
      const box = new THREE.Box3();
      group.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrix));
      });
      return box;
    };
    const smallSize = bounds(small.group).getSize(new THREE.Vector3());
    const normalSize = bounds(normal.group).getSize(new THREE.Vector3());
    expect(smallSize.x / normalSize.x).toBeCloseTo(.5, 2);
    expect(smallSize.y / normalSize.y).toBeCloseTo(.5, 2);
    expect(smallSize.z / normalSize.z).toBeCloseTo(.5, 2);
    small.dispose(); normal.dispose();
  });

  it('keeps every real foundation sample below the shared base and collider top', () => {
    for (const placement of ARCH_PLACEMENTS) {
      const baseY = architecturalBaseY(placement, terrainHeight);
      const colliders = architecturalPillarColliders(placement, terrainHeight);
      expect(colliders.every(collider => collider.baseY === baseY)).toBe(true);
      expect(colliders.every(collider => Math.abs(collider.height - (baseY + ARCH_HEIGHT * (placement.scale ?? 1) * ARCH_GROUP_SCALE)) < 1e-12)).toBe(true);
      for (const foot of architecturalFootPositions(placement)) {
        for (const localX of [-ARCH_FOUNDATION_HALF_WIDTH, 0, ARCH_FOUNDATION_HALF_WIDTH]) {
          for (const localZ of [-ARCH_FOUNDATION_HALF_DEPTH, 0, ARCH_FOUNDATION_HALF_DEPTH]) {
            const c = Math.cos(placement.rotation), s = Math.sin(placement.rotation);
            const scale = placement.scale ?? 1;
            const x = placement.x + (foot.side * ARCH_PILLAR_HALF_SPAN + localX) * scale * c + localZ * scale * s;
            const z = placement.z - (foot.side * ARCH_PILLAR_HALF_SPAN + localX) * scale * s + localZ * scale * c;
            expect(terrainHeight(x, z)).toBeLessThanOrEqual(baseY);
          }
        }
      }
    }
  });

  it('reports a route conflict when a foundation enters the player clearance envelope', () => {
    const conflicts = findArchitecturalLayoutConflicts([{x: 0, z: 0, rotation: 0}], {routes: [[[3, 0], [5, 0]]]});
    expect(conflicts.some(conflict => conflict.kind === 'route')).toBe(true);
  });

  it('blocks walking through the wide stone skirt before reaching the narrow pillar', () => {
    const ground = () => 0;
    const arch = {x: 0, z: 0, rotation: 0};
    const foundations = architecturalFoundationColliders(arch, ground);
    const motion = stepLocomotion({
      position: {x: ARCH_PILLAR_HALF_SPAN * ARCH_GROUP_SCALE, y: 0, z: 3}, velocityY: 0, dt: 1,
      desiredDxDz: {x: 0, z: -3}, groundHeight: ground, worldRadius: 44,
      obstacles: [...architecturalPillarColliders(arch, ground), ...foundations],
    });
    expect(motion.position.z).toBeGreaterThanOrEqual(foundations[1].r + LOCOMOTION_CONSTANTS.playerRadius - .001);
    expect(motion.position.y).toBe(0);
  });
});
