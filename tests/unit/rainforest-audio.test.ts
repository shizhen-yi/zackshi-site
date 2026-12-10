import {expect, test} from 'vitest';
import {rainforestArrival, rainforestMixAt, rainforestWaterArrival} from '../../world/adventure/rainforest-audio';
import {CANOPY_SPRINGS, MOUNTAIN_STREAMS, RAINFOREST_GROVES, RIVER_FORKS, SPAWN} from '../../world/adventure/terrain';

test('the rainforest fades in at the end of the descent', () => {
  expect(rainforestArrival(.5)).toBe(0);
  expect(rainforestArrival(.82)).toBeCloseTo(.5);
  expect(rainforestArrival(1)).toBe(1);
});

test('the pool enters after the canopy and reaches the same level at landing', () => {
  expect(rainforestWaterArrival(.75)).toBe(0);
  expect(rainforestWaterArrival(.875)).toBeCloseTo(.5);
  expect(rainforestWaterArrival(.94)).toBeLessThan(rainforestArrival(.94));
  expect(rainforestWaterArrival(1)).toBe(1);
});

test('the mountain waterfalls retain their world positions and approach naturally', () => {
  const trailhead = rainforestMixAt(SPAWN.x, SPAWN.z, 1, 0);
  const lookingBack = rainforestMixAt(SPAWN.x, SPAWN.z, -1, 0);
  const north = rainforestMixAt(0, -34, 1, 0);
  expect(north.falls).toHaveLength(MOUNTAIN_STREAMS.length);
  expect(trailhead.falls[0].pan).toBeLessThan(0);
  expect(trailhead.falls[1].pan).toBeGreaterThan(0);
  for (const [index, fall] of north.falls.entries()) {
    expect(lookingBack.falls[index].pan).toBeCloseTo(-trailhead.falls[index].pan);
    expect(fall.level).toBeGreaterThan(trailhead.falls[index].level);
    expect(fall.cutoff).toBeGreaterThan(trailhead.falls[index].cutoff);
  }
});

test('each river follows its actual channel and becomes quiet away from the bank', () => {
  for (const [index, course] of RIVER_FORKS.entries()) {
    const point = course(.77);
    const bank = rainforestMixAt(point.x - 4, point.z, 1, 0).rivers[index];
    const turned = rainforestMixAt(point.x - 4, point.z, -1, 0).rivers[index];
    const inside = rainforestMixAt(point.x, point.z, 1, 0).rivers[index];
    const outside = rainforestMixAt(SPAWN.x, SPAWN.z, 1, 0).rivers[index];
    expect(bank.pan).toBeGreaterThan(.3);
    expect(turned.pan).toBeCloseTo(-bank.pan);
    expect(bank.level).toBeGreaterThan(.1);
    expect(Math.abs(inside.pan)).toBeLessThan(.03);
    expect(inside.cutoff).toBeGreaterThan(outside.cutoff);
    expect(outside.level).toBe(0);
  }
});

test('the natural stereo bed grows stronger near foliage', () => {
  const [x, z] = RAINFOREST_GROVES[0];
  const sheltered = rainforestMixAt(x, z, 1, 0).forest;
  const open = rainforestMixAt(0, 44, 1, 0).forest;
  expect(sheltered.pan).toEqual(0);
  expect(sheltered.level).toBeGreaterThan(open.level);
});

test('each pool comes forward at its shore and pans with the listener', () => {
  for (const [index,pool] of CANOPY_SPRINGS.entries()) {
    const west = rainforestMixAt(pool.x-pool.rx-2,pool.z,1,0).pools[index];
    const east = rainforestMixAt(pool.x+pool.rx+2,pool.z,1,0).pools[index];
    const inside = rainforestMixAt(pool.x,pool.z,1,0).pools[index];
    const distant = rainforestMixAt(pool.x,pool.z+pool.rz+14,1,0).pools[index];
    expect(west.pan).toBeGreaterThan(.75);
    expect(east.pan).toBeCloseTo(-west.pan);
    expect(inside.pan).toBe(0);
    expect(inside.level).toBeGreaterThan(west.level);
    expect(west.level).toBeGreaterThan(distant.level);
    expect(west.cutoff).toBeGreaterThan(distant.cutoff);
    expect(distant.level).toBe(0);
  }
});
