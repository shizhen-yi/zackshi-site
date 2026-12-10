import {describe, expect, it} from 'vitest';
import {InstancedBufferAttribute} from 'three';
import {PLACES, SPAWN} from '../../world/adventure/terrain';
import {surveyedTrails} from '../../world/adventure/trail-chart-data';
import {createTrailNavigation} from '../../world/adventure/trail-navigation';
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
