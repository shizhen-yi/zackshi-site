import {describe,expect,it} from 'vitest';
import {Group,InstancedMesh,Matrix4,Mesh,OrthographicCamera,PlaneGeometry,Vector3,Vector4} from 'three';
import {createBasinHeightSampler} from '../../world/adventure/basin-height';
import {ARRIVAL_SPRING,CANOPY_SPRINGS,inCanopySpring,PLACES,terrainHeight,WORLD_RADIUS} from '../../world/adventure/terrain';
import {TRAIL_ROUTES,trailCurve} from '../../world/adventure/stone-trails';
import {ARCH_PLACEMENTS,architecturalFootPositions} from '../../world/adventure/architectural-layout';
import {buildBasinGeometry} from '../../world/adventure/basin-geometry';
import {createSpringFish} from '../../world/adventure/spring-fish';
import {buildCanopySprings} from '../../world/adventure/canopy-springs';
import {createCanopyGrazers} from '../../world/adventure/canopy-grazer';
import {createLivingSignal} from '../../world/adventure/living-signal';
import {createTerrainDrawRange,prepareTerrainDrawStrips} from '../../world/adventure/terrain-draw-range';

describe('walkable basin relief',()=>{
 it('keeps the dorsal fin submerged and the belly and tail above the basin during a splash',()=>{
  const ground=createBasinHeightSampler(buildBasinGeometry());
  const ripple=new Vector4(ARRIVAL_SPRING.x+1,ARRIVAL_SPRING.z,0,0);
  const fish=createSpringFish({value:0},[ripple],ground);
  const matrix=new Matrix4(), point=new Vector3();
  let clearance=Infinity;
  for(let frame=0;frame<240;frame++){
   const time=frame/24;
   if(frame===48)ripple.set(ripple.x,ripple.y,time,1);
   fish.update(time);
   for(const pool of fish.root.children as InstancedMesh[]){
    for(let i=0;i<pool.count;i++){
     pool.getMatrixAt(i,matrix);
     point.set(0,.165,-.078).applyMatrix4(matrix);
     clearance=Math.min(clearance,-point.y);
     point.set(0,-.095,0).applyMatrix4(matrix).add(pool.position);
     clearance=Math.min(clearance,point.y-ground(point.x,point.z));
     point.set(-.012,-.101,-.477).applyMatrix4(matrix).add(pool.position);
     clearance=Math.min(clearance,point.y-ground(point.x,point.z));
    }
   }
  }
  expect(clearance).toBeGreaterThan(0);
 });
 it('limits submitted terrain strips and restores the previous range even after a failed draw',()=>{
  const terrain = new Mesh(new PlaneGeometry(24,48,24,48).rotateX(-Math.PI/2));
  const camera = new OrthographicCamera(-3,3,3,-3,.1,20);
  camera.position.set(0,9,-16);
  camera.lookAt(0,0,-16);
  camera.updateWorldMatrix(true,false);
  const drawVisible = createTerrainDrawRange(terrain,24,48)!;
  const initialCount = terrain.geometry.index!.count - 12;
  terrain.geometry.setDrawRange(6,initialCount);
  expect(()=>drawVisible(camera,()=>{
   expect(terrain.geometry.drawRange).toEqual({start:6,count:24*6*12-6});
   throw new Error('test draw failure');
  })).toThrow('test draw failure');
  expect(terrain.geometry.drawRange).toEqual({start:6,count:initialCount});
  camera.position.z=-100;
  camera.updateWorldMatrix(true,false);
  drawVisible(camera,()=>expect(terrain.geometry.drawRange.count).toBe(0));
  expect(terrain.geometry.drawRange).toEqual({start:6,count:initialCount});
  terrain.geometry.dispose();
 });
 it('uses worker-prepared bounds without visiting terrain vertices again',()=>{
  const terrain = new Mesh(new PlaneGeometry(24,48,24,48).rotateX(-Math.PI/2));
  const camera = new OrthographicCamera(-3,3,3,-3,.1,20);
  camera.position.set(0,9,-16);
  camera.lookAt(0,0,-16);
  camera.updateWorldMatrix(true,false);
  const strips = structuredClone(prepareTerrainDrawStrips(terrain.geometry,24,48));
  expect(strips).toHaveLength(4);
  const fallback = createTerrainDrawRange(terrain,24,48)!;
  let expected: {start:number;count:number} | undefined;
  fallback(camera,()=>{expected={...terrain.geometry.drawRange};});
  // A supplied table already owns the bounds. Install it with no CPU-accessible geometry.
  terrain.geometry.deleteAttribute('position');
  const fromWorker=createTerrainDrawRange(terrain,24,48,strips)!;
  fromWorker(camera,()=>expect(terrain.geometry.drawRange).toEqual(expected));
  terrain.geometry.dispose();
 });
 it('samples both faces of the rendered basin grid including its outer edge',()=>{
  const grid=new PlaneGeometry(4,2,2,1);
  grid.rotateX(-Math.PI/2);
  const p=grid.getAttribute('position');
  [0,2,4,3,10,8].forEach((y,i)=>p.setY(i,y));
  const heightAt=createBasinHeightSampler(grid);
  expect(heightAt(-1.5,-.5)).toBeCloseTo(1.25);
  expect(heightAt(-.5,.5)).toBeCloseTo(6.25);
  expect(heightAt(-1,0)).toBeCloseTo(2.5);
  expect(heightAt(2,1)).toBeCloseTo(8);
  expect(heightAt(0,-1)).toBeCloseTo(2);
  expect(heightAt(2.1,0)).toBeNaN();
  grid.dispose();
 });
 it('keeps the four authored landmark foundations level',()=>{
  for(const place of PLACES)for(let angle=0;angle<Math.PI*2;angle+=.2){
   expect(terrainHeight(place.x+Math.cos(angle)*5.5,place.z+Math.sin(angle)*5.5)).toBeCloseTo(.15,6);
  }
 });
 it('keeps the paved routes below the locomotion slope limit',()=>{
  for(const route of TRAIL_ROUTES){
   const points=trailCurve(route).getSpacedPoints(240);
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],distance=Math.hypot(b.x-a.x,b.z-a.z);
    expect(Math.abs(terrainHeight(b.x,b.z)-terrainHeight(a.x,a.z))/distance).toBeLessThan(.8);
   }
  }
 });
 it('keeps springs shallow and outside the paved routes and station cores',()=>{
  for(const spring of CANOPY_SPRINGS){
   expect(spring.level-terrainHeight(spring.x,spring.z)).toBeCloseTo(.26);
   expect(inCanopySpring(spring.x,spring.z)).toBe(true);
  }
  for(const route of TRAIL_ROUTES){
   for(const p of trailCurve(route).getSpacedPoints(120))expect(inCanopySpring(p.x,p.z)).toBe(false);
  }
  for(const place of PLACES)expect(inCanopySpring(place.x,place.z)).toBe(false);
 });
 it('samples the real spring bed and starts ripples only on wet footfalls',()=>{
  const basin=buildBasinGeometry();
  const surfaceHeight=createBasinHeightSampler(basin);
  const water=buildCanopySprings({value:0},surfaceHeight);
  const surfaces=water.root.children.filter(child=>child.name==='SpringSurface');
  expect(surfaces).toHaveLength(CANOPY_SPRINGS.length);
  for(const [i,spring] of CANOPY_SPRINGS.entries()){
   const mesh=surfaces[i] as import('three').Mesh<PlaneGeometry>;
   const depths=mesh.geometry.getAttribute('aSpringDepth');
   const middle=depths.getX(Math.floor(depths.count/2));
   expect(middle).toBeCloseTo(spring.level-surfaceHeight(spring.x,spring.z));
   expect(depths.getX(0)).toBeLessThan(0);
   expect(water.footfall(spring.x,spring.z,2)).toBe(true);
   expect(water.footfall(spring.x+spring.rx*1.14,spring.z,2)).toBe(false);
  }
  expect(water.footfall(0,20,2)).toBe(false);
  basin.dispose();
 });
 it('moves the shoal when a wet step or scan reaches its pool',()=>{
  const basin=buildBasinGeometry();
  const height=createBasinHeightSampler(basin);
  const calm=buildCanopySprings({value:0},height);
  const spring=ARRIVAL_SPRING,index=CANOPY_SPRINGS.indexOf(spring);
  const pulse=new Vector4(spring.x-6,spring.z,-1,0);
  const signal=createLivingSignal([pulse]);
  const disturbed=buildCanopySprings({value:0},height,undefined,signal);
  const schools=(water:ReturnType<typeof buildCanopySprings>)=>water.root.getObjectByName('SpringShoals')!.children as InstancedMesh[];
  const positions=(pool:InstancedMesh)=>{
   const transform=new Matrix4();
   return Array.from({length:pool.count},(_,i)=>{
    pool.getMatrixAt(i,transform);
    return new Vector3().setFromMatrixPosition(transform);
   });
  };
  const compare=(time:number)=>{
   calm.update(time);
   disturbed.update(time);
   const distances=schools(calm).map((school,site)=>{
    const affected=positions(schools(disturbed)[site]);
    return positions(school).map((p,i)=>p.distanceTo(affected[i]));
   });
   return distances.map(pool=>Math.max(...pool));
  };
  expect(disturbed.footfall(spring.x,spring.z,2)).toBe(true);
  const after=compare(2.54);
  expect(after[index]).toBeGreaterThan(.25);
  expect(after.filter((_,site)=>site!==index)).toEqual(Array(CANOPY_SPRINGS.length-1).fill(0));
  for(const fish of positions(schools(disturbed)[index])){
   const bed=height(spring.x+fish.x,spring.z+fish.z)-spring.level;
   expect(fish.y).toBeGreaterThan(bed+.04);
   expect(fish.y).toBeLessThan(0);
  }
  const still=Array(CANOPY_SPRINGS.length).fill(0);
  expect(compare(4.8)).toEqual(still);
  pulse.z=.08;
  signal.update();
  expect(compare(4.8)).toEqual(still);
  pulse.z=.62;
  const scanned=compare(4.8);
  expect(scanned[index]).toBeGreaterThan(.22);
  expect(scanned.filter((_,site)=>site!==index)).toEqual(still.slice(1));
  pulse.z=-1;
  signal.update();
  expect(compare(4.8)).toEqual(still);
  basin.dispose();
 });
 it('turns a grazing head toward the passing wave, with a nearby visitor taking priority',()=>{
  const world=new Group(),pulse=new Vector4(0,0,-1,0);
  const signal=createLivingSignal([pulse]);
  const update=createCanopyGrazers(world,()=>0,[],signal);
  update(0);
  const [grazer,...others]=world.children;
  const head=grazer.getObjectByName('GrazerHead')!;
  const ears=head.getObjectByName('GrazerEars') as InstancedMesh;
  function earLift(){
   const pose=new Matrix4();
   ears.getMatrixAt(0,pose);
   return new Vector3(0,0,1).transformDirection(pose).y;
  }
  const source=grazer.localToWorld(new Vector3(5,0,0));
  const visitor=grazer.localToWorld(new Vector3(-6,0,0));
  let frame=0;
  const advance=(frames:number,sentAt=0)=>{
   const end=frame+frames;
   while(frame<end){
    frame++;
    pulse.set(source.x,source.z,(frame-sentAt)/60,1);
    signal.update();
    update(frame/60,visitor);
   }
  };
  advance(18);
  expect(grazer.userData.behavior).toBe('forage');
  const resting=earLift();
  advance(26);
  expect(earLift()).toBeGreaterThan(resting+.15);
  expect(grazer.userData.behavior).toBe('listen');
  expect(head.rotation.x).toBeGreaterThan(0);
  expect(head.rotation.y).toBeLessThan(-.4);
  expect(others.every(a=>a.userData.behavior==='forage')).toBe(true);
  advance(100);
  expect(grazer.userData.behavior).toBe('forage');
  expect(head.rotation.x).toBeLessThan(-.18);
  expect(earLift()).toBeLessThan(resting+.1);
  grazer.localToWorld(visitor.set(-2,0,0));
  grazer.localToWorld(source.set(5,0,0));
  advance(44,frame);
  expect(grazer.userData.behavior).toBe('alert');
  expect(head.rotation.y).toBeGreaterThan(.4);
 });
 it('plants grazing feet on the slope and holds them while the animal watches the visitor',()=>{
  const world=new Group();
  const ground=(x:number,z:number)=>.035*x+.021*z;
  const update=createCanopyGrazers(world,ground);
  const animal=world.children[0];
  const head=animal.getObjectByName('GrazerHead')!;
  const legs=animal.children.filter(part=>part.name==='GrazerLowerLeg');
  expect(legs).toHaveLength(4);
  const boots=()=>legs.map(part=>part.localToWorld(new Vector3(0,-.458,0)));
  update(0);
  const start=animal.position.clone();
  let last=boots(), planted=0;
  for(let frame=1;frame<=180;frame++){
   update(frame/60);
   const next=boots();
   planted+=next.filter((foot,i)=>foot.distanceTo(last[i])<.006).length;
   for(const foot of next){
    expect(foot.y-ground(foot.x,foot.z)).toBeGreaterThan(-.045);
    expect(foot.y-ground(foot.x,foot.z)).toBeLessThan(.18);
   }
   last=next;
  }
  expect(animal.position.distanceTo(start)).toBeGreaterThan(.5);
  expect(planted/(180*4)).toBeGreaterThan(.61);
  const visitor=animal.localToWorld(new Vector3(2,0,.1));
  for(let frame=181;frame<=290;frame++)update(frame/60,visitor);
  expect(animal.userData.behavior).toBe('alert');
  const ready=boots();
  for(let frame=291;frame<=340;frame++)update(frame/60,visitor);
  expect(boots().every((foot,i)=>foot.distanceTo(ready[i])<.008)).toBe(true);
  expect(Math.abs(head.rotation.y)).toBeGreaterThan(.33);
  const stopped=animal.position.clone();
  for(let frame=341;frame<=430;frame++)update(frame/60);
  expect(animal.userData.behavior).toBe('forage');
  expect(animal.position.distanceTo(stopped)).toBeGreaterThan(.20);
 });
 it('keeps the rendered 0.75m ground triangles close to the physics surface',()=>{
  // Centers of rendered triangles: feet should not visibly float or sink on
  // the new shoulders between mesh vertices and analytic collision samples.
  for(let x=-39;x<39;x+=.75)for(let z=-39;z<39;z+=.75){
   if(Math.hypot(x,z)>42)continue;
   const rendered=(terrainHeight(x,z)+terrainHeight(x+.75,z)+terrainHeight(x,z+.75))/3-.025;
   expect(Math.abs(rendered-terrainHeight(x+.25,z+.25))).toBeLessThan(.12);
  }
 });
 it('retains the previous basin heights just inside the original boundary',()=>{
  // Reference heights recovered from vertices in the previous landscape snapshot.
  for (const [x,z,y] of [[48,2.25,.287288],[-45,16.5,-.157531],[-18,-45,-.390195],[18.75,42.75,-.135025],[0,-49.5,-.286752],[0,49.5,1.125281]]) {
   expect(terrainHeight(x,z)).toBeCloseTo(y,5);
  }
 });
 it('renders a continuous steep ridge well inside the mesh safety boundary',()=>{
  const basin=buildBasinGeometry();
  const renderedHeight=createBasinHeightSampler(basin);
  for(let heading=0;heading<72;heading++){
   const angle=heading*Math.PI/36;
   const sample=(r:number)=>renderedHeight(r*Math.cos(angle),r*Math.sin(angle));
   const floor=sample(50);
   let previous=floor, crest=floor, steepest=0;
   for(let r=50.5;r<=66;r+=.5){
    const height=sample(r);
    crest=Math.max(crest,height);
    steepest=Math.max(steepest,(height-previous)/.5);
    previous=height;
   }
   expect(crest-floor).toBeGreaterThan(10);
   expect(steepest).toBeGreaterThan(1);
  }
  expect(WORLD_RADIUS).toBeGreaterThanOrEqual(84);
  expect(WORLD_RADIUS).toBeLessThan(basin.parameters.width/2);
  basin.dispose();
 });
 it('keeps distinct geological envelopes outside the flat landmark cores',()=>{
  // The values are sampled beyond the 5.8m foundation flattening, so this
  // checks authored spatial forms rather than the shared platform rule.
  expect(terrainHeight(-20,-7)).toBeLessThan(terrainHeight(-28,-7)-.6); // PainBomber hollow / shoulder
  expect(terrainHeight(29,-20)).toBeGreaterThan(terrainHeight(17,-29)+.5); // Zhiji shelf / hollow
  expect(terrainHeight(32,23)).toBeGreaterThan(terrainHeight(24,27)+.6); // VirtualPad rim / basin
 });
 it('keeps the relocated arch feet within one metre of crosswise level',()=>{
  for(const arch of ARCH_PLACEMENTS){
   const feet=architecturalFootPositions(arch);
   expect(Math.abs(terrainHeight(feet[0].x,feet[0].z)-terrainHeight(feet[1].x,feet[1].z))).toBeLessThan(1);
  }
 });
});
