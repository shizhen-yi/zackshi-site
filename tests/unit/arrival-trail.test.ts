import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARRIVAL_TRAIL_SAMPLES, writeArrivalTrail } from '../../world/adventure/arrival-trail';
import { ARCH_PLACEMENTS } from '../../world/adventure/architectural-layout';
import { nextObjective } from '../../world/adventure/navigation';
import { surveyedTrails } from '../../world/adventure/trail-chart-data';
import { createTrailNavigation } from '../../world/adventure/trail-navigation';
import { SPAWN, terrainHeight } from '../../world/adventure/terrain';

function sample(found: string[] = []) {
  const points: THREE.Vector3[] = [];
  const length = writeArrivalTrail(points, new Set(found));
  return { points, length };
}

describe('arrival trail', () => {
  it('writes a fixed, terrain-following ribbon from the first arch', () => {
    const { points, length } = sample();
    expect(points).toHaveLength(ARRIVAL_TRAIL_SAMPLES);
    expect(length).toBeGreaterThan(20);
    expect(length).toBeLessThanOrEqual(28);
    expect(points[0].x).toBeCloseTo(-8, 0);
    expect(points[0].z).toBeCloseTo(4, 0);
    for (const point of points) expect(point.y).toBeCloseTo(terrainHeight(point.x, point.z) + .2, 5);
  });

  it('places each sample on the mapped walking course through the final return trip', () => {
    const routeTo = createTrailNavigation(surveyedTrails);
    const marked: string[] = [];
    for (let discovered = 0; discovered <= 3; discovered++) {
      const objective = nextObjective(SPAWN, marked);
      const road = routeTo(ARCH_PLACEMENTS[0], objective);
      for (const {x, z} of sample(marked).points) {
        const distances = road.slice(1).map(([bx, bz], i) => {
          const [ax, az] = road[i], dx = bx - ax, dz = bz - az;
          const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
          return Math.hypot(x - ax - t * dx, z - az - t * dz);
        });
        expect(Math.min(...distances)).toBeLessThan(.001);
      }
      marked.push(objective.id);
    }
  });

  it('keeps the approach identical and turns at the fork for the next objective', () => {
    const fresh = sample();
    const afterVirtualPad = sample(['virtualpad']);
    expect(afterVirtualPad.points[0].distanceTo(fresh.points[0])).toBeLessThan(0.001);
    expect(afterVirtualPad.points[18].distanceTo(fresh.points[18])).toBeGreaterThan(1);
    expect(fresh.points.at(-1)!.z).toBeGreaterThan(afterVirtualPad.points.at(-1)!.z + 2);
  });
});
