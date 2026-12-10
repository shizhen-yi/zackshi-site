import {describe,expect,it} from 'vitest';
import {Group} from 'three';
import {createCanopyGrazers,type GrazerObstacle} from '../../world/adventure/canopy-grazer';

describe('canopy grazer obstacle navigation',()=>{
 it('keeps an authored herd path clear when a shared solid is added after construction',()=>{
  const world=new Group();
  const ground=(x:number,z:number)=>.035*x+.021*z;
  const obstacles: GrazerObstacle[]=[];
  // The array is deliberately empty at construction. This mirrors the engine
  // installing environment solids after the biome creates its fauna.
  const update=createCanopyGrazers(world,ground,obstacles);
  const animal=world.children[0];
  update(0);
  const start=animal.position.clone();
  const obstacle: GrazerObstacle={x:start.x,z:start.z,r:.28,height:1.8};
  obstacles.push(obstacle);

  const startHeading=animal.rotation.y;
  for(let frame=1;frame<=240;frame++){
   update(frame/60);
   const distance=Math.hypot(animal.position.x-obstacle.x,animal.position.z-obstacle.z);
   const required=obstacle.r+animal.scale.x*.50;
   expect(distance).toBeGreaterThanOrEqual(required-.012);
   expect(animal.visible).toBe(true);
   expect(Number.isFinite(animal.position.y)).toBe(true);
   expect(animal.position.y-ground(animal.position.x,animal.position.z)).toBeGreaterThan(-.30);
   expect(Number.isFinite(animal.rotation.y)).toBe(true);
  }
  expect(animal.position.distanceTo(start)).toBeGreaterThan(.35);
  expect(Math.abs(animal.rotation.y-startHeading)).toBeGreaterThan(.02);
 });
});
