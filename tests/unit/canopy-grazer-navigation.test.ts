import {describe,expect,it} from 'vitest';
import {Group,Vector3} from 'three';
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

 it('replants all four hooves after a close approach from any side',()=>{
  for(let side=0;side<4;side++){
   const world=new Group(),update=createCanopyGrazers(world,()=>0);
   const animal=world.children[0],angle=side*Math.PI/2;
   const legs=animal.children.filter(node=>node.name==='GrazerLowerLeg');
   expect(legs).toHaveLength(4);
   for(let frame=0;frame<120;frame++)update(frame/60);
   const start=animal.position.clone();
   const visitor=animal.localToWorld(new Vector3(.3*Math.sin(angle),0,.3*Math.cos(angle)));
   const last=start.clone();
   for(let frame=120;frame<240;frame++){
    update(frame/60,visitor);
    expect(animal.position.distanceTo(last)).toBeLessThan(.04);
    last.copy(animal.position);
    const planted=legs.filter(leg=>leg.localToWorld(new Vector3(0,-.458,0)).y<.03);
    expect(planted.length).toBeGreaterThanOrEqual(2);
   }
   expect(animal.position.distanceTo(start)).toBeGreaterThan(.5);
   for(const leg of legs)expect(leg.localToWorld(new Vector3(0,-.458,0)).y).toBeCloseTo(.016,3);
  }
 });
});
