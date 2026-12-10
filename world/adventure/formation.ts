import {Vector3, type BufferGeometry, type Vector3Tuple} from 'three';
import type {buildSkyGardenSurfaces} from './sky-gardens';

export const prologueParticleCount = (compact: boolean) => (compact ? 64 : 512) * 1024;
export const FORMATION_LANES = 32;
export const CLIFF_LANES = 5;
export const SURFACE_LIGHT_CHANNELS = 2;
export const STAR_FLIGHT_EYE = [0, 36, 76] as const;

export type FormationTargets = {
  positions: Float32Array;
  surfaceLight: Uint8Array;
  summit?: Vector3Tuple;
};

export type FormationSurface = {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  weight: number;
  uv?: ArrayLike<number>;
  dawn?: ArrayLike<number>;
  accepts?: (x: number, y: number, z: number) => boolean;
};

function seeded(seed: number) {
  let value = seed >>> 0;
  return () => ((value = Math.imul(1664525, value) + 1013904223) >>> 0) / 4294967296;
}

/** Pure area-weighted triangle sampler for the final rendered surfaces. */
export function sampleFormationTargets(surfaces: readonly FormationSurface[], count: number, seed = 0x5a17c0de, light?: Uint8Array) {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const result = new Float32Array(total * 3);
  if (!total || !surfaces.length) return result;
  const random = seeded(seed);
  const pools = surfaces.map(surface => {
    const candidates: Array<{a:number;b:number;c:number;area:number}> = [];
    let totalArea = 0;
    for (let i = 0; i + 2 < surface.indices.length; i += 3) {
      const a = surface.indices[i] * 3, b = surface.indices[i + 1] * 3, c = surface.indices[i + 2] * 3;
      const ax = surface.positions[a], ay = surface.positions[a + 1], az = surface.positions[a + 2];
      const bx = surface.positions[b], by = surface.positions[b + 1], bz = surface.positions[b + 2];
      const cx = surface.positions[c], cy = surface.positions[c + 1], cz = surface.positions[c + 2];
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      if (surface.accepts && !surface.accepts(mx, my, mz)) continue;
      const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
      const area = Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx) * .5;
      if (!Number.isFinite(area) || area <= 1e-8) continue;
      totalArea += area; candidates.push({a,b,c,area});
    }
    const cdf = new Float64Array(candidates.length);
    let accumulated = 0;
    candidates.forEach((candidate,index) => { accumulated += candidate.area; cdf[index] = accumulated; });
    return {surface,candidates,cdf,totalArea,weightedArea:Math.max(0,surface.weight)};
  }).filter(pool => pool.candidates.length && pool.weightedArea > 0);
  const allWeight = pools.reduce((sum,pool) => sum + pool.weightedArea, 0);
  if (!allWeight) return result;
  for (let i = 0; i < total; i += 1) {
    let pick = random() * allWeight, pool = pools[pools.length - 1];
    for (const candidate of pools) { pick -= candidate.weightedArea; if (pick <= 0) { pool = candidate; break; } }
    const trianglePick = random() * pool.totalArea;
    let low = 0, high = pool.cdf.length - 1;
    while (low < high) { const middle = (low + high) >>> 1; if (pool.cdf[middle] >= trianglePick) high = middle; else low = middle + 1; }
    const triangle = pool.candidates[low];
    let u = random(), v = random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, offset = i * 3;
    result[offset] = pool.surface.positions[triangle.a] * w + pool.surface.positions[triangle.b] * u + pool.surface.positions[triangle.c] * v;
    result[offset + 1] = pool.surface.positions[triangle.a + 1] * w + pool.surface.positions[triangle.b + 1] * u + pool.surface.positions[triangle.c + 1] * v;
    result[offset + 2] = pool.surface.positions[triangle.a + 2] * w + pool.surface.positions[triangle.b + 2] * u + pool.surface.positions[triangle.c + 2] * v;
    const {uv,dawn} = pool.surface;
    if (light && uv && dawn) {
      const a = triangle.a / 3, b = triangle.b / 3, c = triangle.c / 3;
      const slot = i * SURFACE_LIGHT_CHANNELS;
      light[slot] = Math.round((uv[a * 2 + 1] * w + uv[b * 2 + 1] * u + uv[c * 2 + 1] * v) * 255);
      light[slot + 1] = Math.round((dawn[a] * w + dawn[b] * u + dawn[c] * v) * 255);
    }
  }
  return result;
}

/** Choose the visible summit from the same sampled triangles the particles land on. */
export function openingSummit(surface: Float32Array): Vector3 {
  const summit = new Vector3();
  let highest = -Infinity;
  // Select by elevation angle from the flying camera, within the left-hand saddle.
  // Every fourth sample still covers thousands of real mountain-face positions.
  for (let i = 0; i + 2 < surface.length; i += 12) {
    const x = surface[i], y = surface[i + 1], z = surface[i + 2];
    const distance = STAR_FLIGHT_EYE[2] - z;
    if (z > -85 || x / distance < -.51 || x / distance > -.23) continue;
    const angle = (y - STAR_FLIGHT_EYE[1]) / distance;
    if (angle > highest) {
      highest = angle;
      summit.set(x, y, z);
    }
  }
  return summit;
}

export function landscapeFormation(
  basin: BufferGeometry,
  mountain: BufferGeometry,
  sky: ReturnType<typeof buildSkyGardenSurfaces>,
  count: number,
): FormationTargets {
  const surface = (g: BufferGeometry, weight: number, accepts?: FormationSurface['accepts']): FormationSurface => ({
    positions: g.getAttribute('position').array, indices: g.getIndex()!.array,
    uv: g.getAttribute('uv')?.array, dawn:g.getAttribute('aDawnStart')?.array, weight, accepts,
  });
  // Interleave the meshes so a shorter draw range keeps the same silhouette.
  // Sample the ledge/flow coordinate and lighting time at the particle's
  // exact barycentric landing point, in the same lanes as the surfaces.
  const blocks = Math.floor(count / FORMATION_LANES), tail = count % FORMATION_LANES;
  const cliffCount = blocks * CLIFF_LANES + Math.min(CLIFF_LANES, tail);
  const waterCount = blocks + Number(tail > CLIFF_LANES);
  const cliffLight = new Uint8Array(cliffCount * SURFACE_LIGHT_CHANNELS);
  const waterLight = new Uint8Array(waterCount * SURFACE_LIGHT_CHANNELS);
  const cliffs = sampleFormationTargets([surface(sky.cliffs, 1)], cliffCount, 0xd64c38, cliffLight);
  const water = sampleFormationTargets([surface(sky.water, 1)], waterCount, 0x6f839b, waterLight);
  const land = sampleFormationTargets([
    surface(basin, .65, (x, _y, z) => Math.hypot(x, z) <= 90),
    surface(mountain, .35, (x, y, z) => {
      const radius = Math.hypot(x, z);
      return radius >= 105 && radius <= 230 && y > 1.5;
    }),
  ], count - cliffCount - waterCount);
  const positions = new Float32Array(count * 3), surfaceLight = new Uint8Array(count * SURFACE_LIGHT_CHANNELS);
  let cliffAt = 0, waterAt = 0, landAt = 0;
  for (let i = 0; i < count; i++) {
    const lane = i % FORMATION_LANES;
    const source = lane < CLIFF_LANES ? cliffs : lane === CLIFF_LANES ? water : land;
    if (lane <= CLIFF_LANES) {
      const light = lane < CLIFF_LANES ? cliffLight : waterLight;
      const slot = (lane < CLIFF_LANES ? cliffAt : waterAt) * SURFACE_LIGHT_CHANNELS;
      surfaceLight[i * SURFACE_LIGHT_CHANNELS] = light[slot];
      surfaceLight[i * SURFACE_LIGHT_CHANNELS + 1] = light[slot + 1];
    }
    const from = (lane < CLIFF_LANES ? cliffAt++ : lane === CLIFF_LANES ? waterAt++ : landAt++) * 3;
    const to = i * 3;
    positions[to] = source[from];
    positions[to + 1] = source[from + 1];
    positions[to + 2] = source[from + 2];
  }
  return {positions, surfaceLight, summit:openingSummit(positions).toArray()};
}
