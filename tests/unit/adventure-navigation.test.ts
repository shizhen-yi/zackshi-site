import {describe,it,expect} from 'vitest';
import {beaconCollisionCylinders,constrainMove,footprintClearance,PLACES,SOLIDS,WORLD_RADIUS,terrainHeight} from '../../world/adventure/terrain';
describe('walkable world navigation',()=>{
 it('keeps every fast-travel arrival outside solid architecture and inside the world',()=>{
  for(const p of PLACES){const a={x:p.x,z:p.z+6.5};expect(Math.hypot(a.x,a.z)).toBeLessThan(WORLD_RADIUS);for(const s of SOLIDS)expect(footprintClearance(a.x,a.z,s)).toBeGreaterThan(.42);expect(constrainMove(a.x,a.z)).toEqual(a);}
 });
 it('never leaves the playable boundary when a player keeps walking outward',()=>{
  for(let i=0;i<72;i++){const a=i/72*Math.PI*2;let p={x:0,z:20};for(let j=0;j<300;j++)p=constrainMove(p.x+Math.cos(a)*.35,p.z+Math.sin(a)*.35);expect(Math.hypot(p.x,p.z)).toBeLessThanOrEqual(WORLD_RADIUS+.00001);}
 });
 it('stops approaches to physical landmark bases before entering their surface',()=>{
  for(const s of SOLIDS){let p={x:s.x,z:s.z+s.r+5};for(let i=0;i<100;i++)p=constrainMove(p.x,p.z-.2);expect(footprintClearance(p.x,p.z,s)).toBeGreaterThanOrEqual(.41999);}
 });
 it('orients the virtualpad end cylinders with the authored positive-Y yaw',()=>{
  const virtualpad=SOLIDS.find(s=>s.id==='virtualpad')!;
  const cylinders=beaconCollisionCylinders(virtualpad);
  expect(cylinders).toHaveLength(13);
  expect(cylinders[0].z).toBeGreaterThan(virtualpad.z);
  expect(cylinders[cylinders.length-1].z).toBeLessThan(virtualpad.z);
  expect(Math.hypot(cylinders[0].x-virtualpad.x,cylinders[0].z-virtualpad.z)).toBeCloseTo(5.06,5);
  expect(Math.hypot(cylinders.at(-1)!.x-virtualpad.x,cylinders.at(-1)!.z-virtualpad.z)).toBeCloseTo(5.06,5);
 });
 it('keeps rotated capsule sides and every cylinder end outside the player margin',()=>{
  for(const solid of SOLIDS){
   const cylinders=beaconCollisionCylinders(solid);
   for(const cylinder of cylinders){
    const normalX=Math.sin(solid.yaw), normalZ=Math.cos(solid.yaw);
    const result=constrainMove(cylinder.x+normalX*(cylinder.r+.2),cylinder.z+normalZ*(cylinder.r+.2));
    expect(footprintClearance(result.x,result.z,solid)).toBeGreaterThanOrEqual(.41999);
   }
  }
  const virtualpad=SOLIDS.find(s=>s.id==='virtualpad')!;
  const sideX=virtualpad.x+Math.sin(virtualpad.yaw)*(virtualpad.depth+.2);
  const sideZ=virtualpad.z+Math.cos(virtualpad.yaw)*(virtualpad.depth+.2);
  expect(footprintClearance(sideX,sideZ,virtualpad)).toBeGreaterThan(.1);
 });
 it('has continuous ground at the authored foundation transitions',()=>{
  for(const p of PLACES)for(const distance of [5.8,9.8])for(let i=0;i<16;i++){const a=i*Math.PI/8,x=p.x+Math.cos(a)*distance,z=p.z+Math.sin(a)*distance;const left=terrainHeight(x-.0001,z),right=terrainHeight(x+.0001,z);expect(Number.isFinite(left)&&Number.isFinite(right)).toBe(true);expect(Math.abs(left-right)).toBeLessThan(.001);}
 });
});
