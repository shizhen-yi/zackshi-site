import {describe, expect, it} from 'vitest';
import {buildBasinGeometry} from '../../world/adventure/basin-geometry';
import {BASIN_INSET, createBasinHeightSampler, createWalkingHeight} from '../../world/adventure/basin-height';
import {LOCOMOTION_CONSTANTS, stepLocomotion, type LocomotionObstacle} from '../../world/adventure/locomotion';
import {LOOKOUT, LOOKOUT_PILLARS} from '../../world/adventure/navigation';
import {terrainHeight, WORLD_RADIUS} from '../../world/adventure/terrain';

const flat = () => 0;
const run = (position: {x:number;y:number;z:number}, velocityY: number, desired: {x:number;z:number}, dt: number, obstacles: readonly LocomotionObstacle[] = [], jumpRequested = false) =>
  stepLocomotion({position, velocityY, desiredDxDz: desired, dt, groundHeight: flat, obstacles, worldRadius: 20, jumpRequested});

describe('adventure locomotion', () => {
  it('jumps over a half-metre obstacle but stops at a high wall', () => {
    const low: LocomotionObstacle[] = [{x: 2, z: 0, r: .7, height: .5}];
    const high = [{x: 2, z: 0, r: .7, height: 2}];
    let jumped = run({x: 0, y: 0, z: 0}, 0, {x: 5, z: 0}, .01, low, true);
    for (let i = 0; i < 80; i += 1) jumped = run(jumped.position, jumped.verticalVelocity, {x: 5, z: 0}, 1 / 60, low);
    expect(jumped.position.x).toBeGreaterThan(2.5);
    expect(jumped.grounded).toBe(true);
    expect(jumped.position.y).toBeCloseTo(0, 2);
    const secondJump = run(jumped.position, jumped.verticalVelocity, {x: 0, z: 0}, .01, low, true);
    expect(secondJump.position.y).toBeGreaterThan(.05);
    const blocked = run({x: 0, y: 0, z: 0}, 0, {x: 8, z: 0}, .5, high);
    expect(blocked.position.x).toBeLessThan(1);
  });

  it('lands from a jump and returns to the ground without sinking', () => {
    let state = run({x: 0, y: 0, z: 0}, 0, {x: 0, z: 0}, 0.01, [], true);
    state = run(state.position, state.verticalVelocity, {x: 0, z: 0}, 0, []);
    let peak = state.position.y;
    for (let i = 0; i < 120; i += 1) {
      state = run(state.position, state.verticalVelocity, {x: 0, z: 0}, 1 / 60, []);
      peak = Math.max(peak, state.position.y);
    }
    expect(peak).toBeGreaterThan(.7);
    expect(state.grounded).toBe(true);
    expect(state.position.y).toBe(0);
  });

  it('does not tunnel through a wall with a large dt', () => {
    const wall: LocomotionObstacle[] = [{x: 2, z: 0, r: .8, height: 2}];
    const result = run({x: 0, y: 0, z: 0}, 0, {x: 20, z: 0}, 1, wall);
    expect(result.position.x).toBeLessThan(2 - .8 + 0.001);
  });

  it('blocks the authored lookout pillars without trapping the center path', () => {
    const walk = (x:number,z:number) => stepLocomotion({
      position:LOOKOUT, velocityY:0, dt:1, desiredDxDz:{x,z}, groundHeight:()=>LOOKOUT.y,
      obstacles:LOOKOUT_PILLARS, worldRadius:Infinity,
    }).position;
    expect(LOOKOUT_PILLARS).toHaveLength(4);
    for(const pillar of LOOKOUT_PILLARS) {
      const dx=pillar.x-LOOKOUT.x, dz=pillar.z-LOOKOUT.z;
      const p=walk(dx,dz);
      const stop=Math.hypot(dx,dz)-pillar.r-LOCOMOTION_CONSTANTS.playerRadius;
      expect(Math.hypot(p.x-LOOKOUT.x,p.z-LOOKOUT.z)).toBeCloseTo(stop,4);
    }
    expect(walk(0,3).z).toBeCloseTo(LOOKOUT.z+3);
  });

  it('keeps the capsule inside the boundary and slides along a wall', () => {
    const wall: LocomotionObstacle[] = [{x: 2, z: 0, r: .8, height: 2}];
    const result = run({x: 0, y: 0, z: 0}, 0, {x: 4, z: 4}, 1, wall);
    expect(Math.hypot(result.position.x, result.position.z)).toBeLessThanOrEqual(19.661);
    expect(result.position.z).toBeGreaterThan(.2);
  });

  it('rejects a slope steeper than 45 degrees instead of snapping upward', () => {
    const ramp = (x: number) => x * 2;
    let result = stepLocomotion({position: {x: 0, y: 0, z: 0}, velocityY: 0, dt: .2, desiredDxDz: {x: 10, z: 0}, groundHeight: ramp, worldRadius: 20});
    for (let i = 0; i < 10; i += 1) result = stepLocomotion({position: result.position, velocityY: result.verticalVelocity, dt: .2, desiredDxDz: {x: 10, z: 0}, groundHeight: ramp, worldRadius: 20});
    expect(result.position.x).toBeLessThan(.05);
  });

  it('slides downhill while preserving a contour traverse on a steep face', () => {
    const ramp = (x: number) => x * 2;
    const diagonal = stepLocomotion({position: {x: 0, y: 0, z: 0}, velocityY: 0,
      dt: .2, desiredDxDz: {x: 8, z: 8}, groundHeight: ramp, worldRadius: 20});
    expect(diagonal.position.z).toBeGreaterThan(.7);
    expect(diagonal.position.x).toBeLessThan(.05);

    let sliding = stepLocomotion({position: {x: 0, y: 0, z: 0}, velocityY: 0,
      dt: 0, desiredDxDz: {x: 0, z: 0}, groundHeight: ramp, worldRadius: 20});
    for (let i = 0; i < 30; i += 1) {
      sliding = stepLocomotion({position: sliding.position, velocityY: sliding.verticalVelocity,
        dt: 1 / 30, desiredDxDz: {x: 0, z: 0}, groundHeight: ramp, worldRadius: 20});
    }
    expect(sliding.position.x).toBeLessThan(-.15);
    expect(sliding.grounded).toBe(true);
  });

  it('applies no terrain slide in midair or on a flat platform over a steep slope', () => {
    const top: LocomotionObstacle = {x: 0, z: 0, r: 1, height: 2};
    const slopedGround = (x: number) => x * 2;
    const result = stepLocomotion({position: {x: 0, y: 6, z: 0}, velocityY: 0,
      dt: .2, desiredDxDz: {x: 0, z: 0}, groundHeight: slopedGround, obstacles: [top], worldRadius: 20});
    expect(result.position.x).toBeCloseTo(0, 6);
    expect(result.position.y).toBeLessThan(6);
    expect(result.grounded).toBe(false);
    const standing = stepLocomotion({position: {x: 0, y: top.height, z: 0}, velocityY: 0,
      dt: .2, desiredDxDz: {x: 0, z: 0}, groundHeight: slopedGround, obstacles: [top], worldRadius: 20});
    expect(standing.position).toEqual({x: 0, y: top.height, z: 0});
    expect(standing.grounded).toBe(true);
  });

  it('crosses the former radius boundary but cannot jump the baked escarpment from any heading', () => {
    for (let heading = 0; heading < 24; heading += 1) {
      const angle = heading * Math.PI / 12;
      const direction = {x: Math.cos(angle), z: Math.sin(angle)};
      const rate = 60;
      const dt = 1 / rate;
      const start = {x: direction.x * 49, y: terrainHeight(direction.x * 49, direction.z * 49), z: direction.z * 49};
      let state = {position: start, verticalVelocity: 0};
      let maxRadius = 0;
      for (let frame = 0; frame < rate * 5; frame += 1) {
        state = stepLocomotion({position: state.position, velocityY: state.verticalVelocity,
          dt, desiredDxDz: {x: direction.x * 5, z: direction.z * 5}, groundHeight: terrainHeight,
          worldRadius: WORLD_RADIUS, jumpRequested: true});
        maxRadius = Math.max(maxRadius, Math.hypot(state.position.x, state.position.z));
      }
      expect(maxRadius).toBeGreaterThan(50.05);
      expect(maxRadius).toBeLessThan(60);
    }
  });

  it('keeps sprinting jump landings on the visible rim around the entire basin', () => {
    const basin = buildBasinGeometry();
    const surface = createBasinHeightSampler(basin);
    const groundHeight = createWalkingHeight(surface);
    let maxDeviation = 0, contacts = 0, furthest = 0;
    for (let degree = 0; degree < 360; degree++) {
      const angle = degree * Math.PI / 180;
      const x = Math.cos(angle), z = Math.sin(angle);
      let position = {x: 49*x, z: 49*z, y: groundHeight(49*x, 49*z)}, velocityY = 0;
      for (let frame = 0; frame < 120; frame++) {
        const next = stepLocomotion({position, velocityY, dt: 1/30, desiredDxDz: {x: x*5.45, z: z*5.45},
          jumpRequested: true, worldRadius: WORLD_RADIUS, groundHeight});
        position = next.position;
        velocityY = next.verticalVelocity;
        furthest = Math.max(furthest, Math.hypot(position.x, position.z));
        if (!next.grounded) continue;
        contacts++;
        const clearance = position.y - surface(position.x, position.z);
        maxDeviation = Math.max(maxDeviation, Math.abs(clearance - BASIN_INSET));
      }
    }
    basin.dispose();
    expect(contacts).toBeGreaterThan(360);
    expect(maxDeviation).toBeLessThan(.001);
    expect(furthest).toBeGreaterThan(50);
    expect(furthest).toBeLessThan(60);
  });

  it('keeps downhill slide distance stable across display rates', () => {
    const ramp = (x: number) => x * 2;
    const distances = [30, 60, 144].map(rate => {
      const dt = 1 / rate;
      let state = {position: {x: 0, y: 0, z: 0}, verticalVelocity: 0};
      for (let frame = 0; frame < rate; frame += 1) {
        state = stepLocomotion({position: state.position, velocityY: state.verticalVelocity,
          dt, desiredDxDz: {x: 0, z: 0}, groundHeight: ramp, worldRadius: 20});
      }
      return state.position.x;
    });
    expect(Math.max(...distances)).toBeLessThan(-.3);
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(.12);
  });

  it('keeps downhill travel supported while allowing a deliberate jump', () => {
    const groundHeight = (x: number) => -.17 * x;
    const input = {position: {x: 0, y: 0, z: 0}, velocityY: 0, dt: 1 / 60,
      desiredDxDz: {x: 5.45, z: 0}, groundHeight, worldRadius: 20};
    const downhill = stepLocomotion(input);
    expect(downhill.grounded).toBe(true);
    expect(downhill.verticalVelocity).toBe(0);
    expect(downhill.position.y).toBeCloseTo(groundHeight(downhill.position.x), 7);
    const jump = stepLocomotion({...input, jumpRequested: true});
    expect(jump.grounded).toBe(false);
    expect(jump.verticalVelocity).toBeGreaterThan(0);
  });

  it('does not lift the player onto a wall merely because its circle overlaps', () => {
    const wall: LocomotionObstacle[] = [{x: .5, z: 0, r: .8, height: 2}];
    const result = run({x: 0, y: 0, z: 0}, 0, {x: 0, z: 0}, .2, wall);
    expect(result.position.y).toBe(0);
    expect(result.grounded).toBe(true);
  });

  it('keeps the player on a low obstacle across frames and allows a second jump', () => {
    const step: LocomotionObstacle[] = [{x: 0, z: 0, r: .8, height: .2}];
    let state = run({x: 0, y: .2, z: 0}, 0, {x: 0, z: 0}, 1 / 60, step);
    for (let i = 0; i < 12; i += 1) {
      state = run(state.position, state.verticalVelocity, {x: 0, z: 0}, 1 / 60, step);
      expect(state.position.y).toBeCloseTo(.2, 5);
      expect(state.grounded).toBe(true);
    }
    const jumped = run(state.position, state.verticalVelocity, {x: 0, z: 0}, 1 / 60, step, true);
    expect(jumped.position.y).toBeGreaterThan(.2);
    expect(jumped.verticalVelocity).toBeGreaterThan(0);
  });
});
