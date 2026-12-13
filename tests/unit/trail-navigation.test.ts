import {describe, expect, it} from 'vitest';
import {InstancedBufferAttribute} from 'three';
import {PLACES, SPAWN} from '../../world/adventure/terrain';
import {surveyedTrails} from '../../world/adventure/trail-chart-data';
import {createTrailNavigation, travelCourse} from '../../world/adventure/trail-navigation';
import {createTrailGuidance} from '../../world/adventure/trail-guidance';

const directions = createTrailNavigation(surveyedTrails);
const pad = PLACES.find(p => p.id === 'virtualpad')!;
const paving = new Set(surveyedTrails.flatMap(trail =>
  trail.slice(1).flatMap((b,i) => [`${trail[i]}:${b}`, `${b}:${trail[i]}`])));

describe('field map walking directions', () => {
  it('takes the first right fork toward the controller', () => {
    const path = directions(SPAWN, pad);
    expect(path[0]).toEqual([SPAWN.x, SPAWN.z]);
    expect(path).toContainEqual([4,8]);
    expect(path).toContainEqual([8,7]);
    expect(path).not.toContainEqual([0,-4]);
  });

  it('guides walkers around the right fork while the airborne needle points directly to the console', () => {
    const path = directions(SPAWN, pad);
    const start = travelCourse(SPAWN, pad, path);
    expect(start.distance).toBe(35);
    expect(start.aim.z).toBeLessThan(17);
    expect(start.aim.x).toBeGreaterThan(0);
    expect(start.aim.x).toBeLessThan(2);
    const fork = {x:4,z:8};
    expect(travelCourse(fork, pad, directions(fork, pad)).aim.x).toBeGreaterThan(7);
    expect(travelCourse(SPAWN, pad, [])).toEqual({aim:pad, distance:25});
    const shortcut = {x:12,z:20};
    expect(travelCourse(shortcut, pad, directions(shortcut, pad))).toEqual({aim:pad, distance:13});
  });

  it('cuts across the grass without snapping at the edge of the first path', () => {
    let last = {distance:35, angle:Math.PI/8};
    for (let i=0; i<=120; i++) {
      const point = {x:i/10, z:SPAWN.z};
      const {distance, aim} = travelCourse(point, pad, directions(point,pad));
      const angle = Math.atan2(aim.x-point.x, point.z-aim.z);
      expect(Math.abs(distance-last.distance)).toBeLessThanOrEqual(1);
      expect(Math.abs(angle-last.angle)).toBeLessThan(Math.PI/24);
      last = {distance, angle};
    }
    expect(last.distance).toBe(13);
  });

  it('measures the line drawn from the player, including the join and final approach', () => {
    for (const x of [0, 3.2, 7, 8-Number.EPSILON*4, 8]) {
      const route = [[0,20], [0,12], [8,10]] as const;
      const player = {x,z:20};
      const {via, distance} = travelCourse(player, pad, route);
      const points = [[x,20], ...(via ?? []), [pad.x,pad.z]];
      const length = points.slice(1).reduce((d,[u,v],i) =>
        d + Math.hypot(u-points[i][0],v-points[i][1]), 0);
      expect(distance).toBe(Math.round(length));
      if (x===3.2) expect(via?.length).toBeGreaterThan(0);
    }
  });

  it('counts down without turning back between successive slabs on all four routes', () => {
    for (const target of PLACES) {
      const path = directions(SPAWN, target);
      let last = Infinity;
      for (let i=1; i<path.length; i++) {
        const [x,z] = path[i-1], dx=path[i][0]-x, dz=path[i][1]-z;
        for (const t of [0,.25,.5,.75]) {
          const point = {x:x+dx*t,z:z+dz*t};
          const {distance,aim} = travelCourse(point, target, directions(point,target));
          expect(distance).toBeLessThanOrEqual(last);
          expect((aim.x-point.x)*dx+(aim.z-point.z)*dz).toBeGreaterThan(0);
          last = distance;
        }
      }
    }
  });

  it('stays on contiguous paving to interaction range for each destination', () => {
    for (const target of PLACES) {
      for (const player of [SPAWN, {x:-32,z:14}, {x:20,z:18}]) {
        if (Math.hypot(target.x-player.x,target.z-player.z) <= 7) continue;
        const path = directions(player,target);
        expect(path.length).toBeGreaterThan(1);
        for(let i=1;i<path.length;i++) expect(paving.has(`${path[i-1]}:${path[i]}`)).toBe(true);
        const [x,z] = path.at(-1)!;
        expect(Math.hypot(x-target.x,z-target.z)).toBeLessThanOrEqual(7);
      }
    }
    expect(directions({x:24,z:20},pad)).toEqual([]);
  });

  it('selects the same road in the scene and on the map when the objective changes', () => {
    const anchors = [[4,8],[8,7],[-15,-12],[-4,-32]].map(([x,z])=>({position:{x,z}}));
    const selected = new InstancedBufferAttribute(new Float32Array(anchors.length),1);
    const update = createTrailGuidance(anchors,selected);
    update(SPAWN,new Set());
    expect(Array.from(selected.array)).toEqual([1,1,0,0]);
    const version = selected.version;
    update({x:.1,z:19.95},new Set());
    expect(selected.version).toBe(version);
    update(SPAWN,new Set(['virtualpad','zhiji']));
    expect(Array.from(selected.array)).toEqual([1,0,1,0]);
  });
});
