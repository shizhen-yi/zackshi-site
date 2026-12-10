import * as THREE from 'three';
import { ARCH_PLACEMENTS } from './architectural-layout';
import { surveyedTrails } from './trail-chart-data';
import { createTrailNavigation } from './trail-navigation';
import { nextObjective } from './navigation';
import { SPAWN, terrainHeight } from './terrain';

/** Number of light samples used to carry the arrival cue into the walkable route. */
export const ARRIVAL_TRAIL_SAMPLES = 24;

let routeTo: ReturnType<typeof createTrailNavigation> | undefined;

/** Sample the surveyed road by distance. Its first 28 metres show the fork
 * from the arch, while the destination itself remains for the player to find. */
export function writeArrivalTrail(points: THREE.Vector3[], found: ReadonlySet<string>): number {
  routeTo ??= createTrailNavigation(surveyedTrails);
  const route = routeTo(ARCH_PLACEMENTS[0], nextObjective(SPAWN, found));
  if (route.length < 2) return 0;
  const lengths = [0];
  for (let i = 1; i < route.length; i++) {
    const [x, z] = route[i], [lastX, lastZ] = route[i - 1];
    lengths.push(lengths[i - 1] + Math.hypot(x - lastX, z - lastZ));
  }
  const distance = Math.min(28, lengths[lengths.length - 1]);
  let link = 0;
  for (let i = 0; i < ARRIVAL_TRAIL_SAMPLES; i++) {
    const along = distance * i / (ARRIVAL_TRAIL_SAMPLES - 1);
    while (link < route.length - 2 && lengths[link + 1] < along) link++;
    const t = (along - lengths[link]) / (lengths[link + 1] - lengths[link]);
    const [ax, az] = route[link], [bx, bz] = route[link + 1];
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const point = points[i] ??= new THREE.Vector3();
    point.set(x, terrainHeight(x, z) + .20, z);
  }
  return distance;
}
