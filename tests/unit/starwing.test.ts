import {readFileSync} from 'node:fs';
import {AnimationMixer, Box3, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SkinnedMesh, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect, it, vi} from 'vitest';
import {LOOKOUT,LOOKOUT_PILLARS} from '../../world/adventure/navigation';
import {TAKEOFF, ValleyFlight} from '../../world/adventure/flight';
import {rigStarwing} from '../../world/adventure/starwing';
import {gaitSpeed} from '../../world/adventure/explorer-gait';
import {createRidingPose} from '../../world/adventure/riding-pose';

async function loadRig(name:'starwing'|'explorer') {
  // Decode the real skeleton and skin weights without requiring a GPU.
  vi.stubGlobal('self',globalThis);
  vi.stubGlobal('createImageBitmap',async()=>({width:1,height:1}));
  try {
    const file=readFileSync(`public/models/adventure/${name}.glb`);
    return await new GLTFLoader().parseAsync(new Uint8Array(file).buffer,'');
  } finally {
    vi.unstubAllGlobals();
  }
}

const loadDragon=async()=>(await loadRig('starwing')).scene;

it('keeps a boot on either flank through the real idle clip and restores the walking rig', async()=>{
  const {scene,animations}=await loadRig('explorer');
  scene.scale.setScalar(1.87/new Box3().setFromObject(scene).getSize(new Vector3()).y);
  const player=new Group();player.add(scene);
  const pose=createRidingPose(scene),mixer=new AnimationMixer(scene);
  const idle=animations.find(clip=>clip.name==='Idle')!;
  mixer.clipAction(idle).play();
  const ride=new ValleyFlight(new Vector3(),0);
  ride.time=6;
  const bone=(name:string)=>scene.getObjectByName('mixamorig'+name)!;
  const point=(name:string)=>bone(name).getWorldPosition(new Vector3());
  for(let i=0;i<12;i++){
    mixer.update(idle.duration/12);
    const hip=bone('Hips').quaternion.clone(),head=bone('Head').quaternion.clone();
    ride.bank=.49*Math.sin(i);
    pose.apply(ride,new Vector3(0,TAKEOFF.saddleY,0));
    for(const side of ['Left','Right']){
      const sign=side==='Left'?-1:1;
      expect(sign*point(side+'Leg').x).toBeGreaterThan(.38);
      expect(sign*point(side+'Foot').x).toBeGreaterThan(.53);
      expect(point(side+'Hand').z).toBeLessThan(-.24);
    }
    expect(Math.abs(point('Head').x)).toBeLessThan(.06);
    pose.restore();
    expect(bone('Hips').quaternion.equals(hip)).toBe(true);
    expect(bone('Head').quaternion.equals(head)).toBe(true);
    expect(scene.position.length()).toBe(0);
  }
});

it('blinks while perched, freezes with the world, and opens its eyes on the next summon', async()=>{
  const root=await loadDragon(),rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const ride=new ValleyFlight(new Vector3(),0),lids=root.getObjectByName('Lids')!;
  ride.summon();
  rig.settle(ride,()=>0);
  const keys=new Set<string>();
  const step=()=>{
    ride.step(1/60,keys,false);
    rig.pose(ride,1/60);
    return lids.scale.y;
  };
  for(let i=0;i<91;i++)expect(step()).toBe(1);
  expect(ride.approach).toBe(1);
  const first=Array.from({length:90},step);
  expect(first[0]).toBe(1);
  expect(Math.min(...first)).toBeLessThan(.01);
  expect(first.at(-1)).toBe(1);
  expect(ride.time).toBe(0);
  for(let i=0;i<480&&lids.scale.y>.01;i++)step();
  const closed=lids.scale.y;
  expect(closed).toBeLessThan(.01);
  rig.pose(ride,0);
  expect(lids.scale.y).toBe(closed);
  ride.summon();
  rig.settle(ride,()=>0);
  expect(step()).toBe(1);
});

it('plants all four paws on the terrace and lifts the toes before folding them back', async()=>{
  const root=await loadDragon(), rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const ride=new ValleyFlight(new Vector3(),0);
  rig.settle(ride,()=>0);
  const claws=new Map<string,(()=>number)[]>(),point=new Vector3();
  root.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    const {skinIndex}=mesh.geometry.attributes;
    for(let i=0;i<skinIndex.count;i++){
      const name=mesh.skeleton.bones[skinIndex.getX(i)].name;
      if(!name.endsWith('Paw'))continue;
      if(!claws.has(name))claws.set(name,[]);
      claws.get(name)!.push(()=>mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).y);
    }
  });
  expect(claws.size).toBe(4);
  const keys=new Set<string>();
  for(let frame=0;frame<=30;frame++){
    if(frame)ride.step(1/60,keys,false);
    rig.pose(ride,1/60);
    rig.frame.updateMatrixWorld(true);
    for(const paw of claws.values()){
      const y=Math.min(...paw.map(height=>height()));
      if(!frame)expect(y).toBeCloseTo(0,2);
      expect(y).toBeGreaterThanOrEqual(0);
      if(frame===30)expect(y).toBeGreaterThan(.15);
    }
  }
});

function checkDeckClearance(frame:Group){
  const point=new Vector3();
  frame.updateMatrixWorld(true);
  frame.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    let lowest=Infinity, postGap=Infinity;
    for(let j=0;j<mesh.geometry.attributes.position.count;j++){
      mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
      if(Math.abs(point.x-LOOKOUT.x)>LOOKOUT.rx||Math.abs(point.z-LOOKOUT.z)>LOOKOUT.rz)continue;
      lowest=Math.min(lowest,point.y-LOOKOUT.y);
      if(point.y<LOOKOUT_PILLARS[0].height)for(const post of LOOKOUT_PILLARS){
        postGap=Math.min(postGap,Math.hypot(point.x-post.x,point.z-post.z)-post.r);
      }
    }
    expect(lowest).toBeGreaterThan(0);
    expect(postGap).toBeGreaterThan(0);
  });
}

it('banks clear of the lookout at full size while the rider dismounts',async()=>{
  const root=await loadDragon(), rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const keys=new Set<string>();
  for(const altitude of [82,92]){
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    ride.time=16;ride.spread=1;ride.position.set(LOOKOUT.x,altitude,LOOKOUT.z+16);
    expect(ride.landOnBridge()).toBe(true);
    for(let i=0;i<150;i++){
      if(ride.step(1/30,keys,false))break;
      rig.pose(ride,1/30);
      if(!ride.dismount)continue;
      expect(root.scale.toArray()).toEqual([1,1,1]);
      checkDeckClearance(rig.frame);
    }
    expect(ride.seated).toBe(0);
    expect(root.position.x).toBeGreaterThan(15);
  }
});

it('meets the visor on slopes and on either side of the lookout without locking the head',async()=>{
  const rig=rigStarwing(await loadDragon(),new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const {scene,animations}=await loadRig('explorer');
  const box=new Box3().setFromObject(scene);
  scene.scale.setScalar(1.87/box.getSize(new Vector3()).y);
  scene.position.y=-box.min.y*scene.scale.y;
  const player=new Group();player.add(scene);
  const pose=createRidingPose(scene),mixer=new AnimationMixer(scene);
  mixer.clipAction(animations.find(a=>a.name==='Idle')!).play();
  const head=scene.getObjectByName('mixamorigHead')!,visor=new Vector3(),target=new Vector3();
  for(const [side,rise] of [[0,.48],[0,-.48],[-1,0],[1,0]]){
    const start=new Vector3(LOOKOUT.x+side*4,LOOKOUT.y,LOOKOUT.z+side*3);
    const ride=new ValleyFlight(start,0,new Set(),side?new Vector3():undefined);
    ride.summon();
    rig.settle(ride,()=>start.y+rise);
    ride.approach=1;
    player.position.copy(start);player.rotation.y=ride.yaw;
    scene.rotation.y=rig.greeting;
    for(let i=0;i<120;i++){
      mixer.update(1/60);
      rig.pose(ride,1/60);
      pose.apply(ride,rig.root.position);
      const idle=head.quaternion.clone();
      pose.greet(ride,rig.eyes);
      head.getWorldPosition(visor);
      visor.y+=.12;
      rig.eyes!.getWorldPosition(target);
      expect(Math.abs(target.y-visor.y)).toBeLessThan(.34);
      expect(head.getWorldDirection(new Vector3()).angleTo(target.sub(visor))).toBeLessThan(.17);
      pose.restore();
      expect(head.quaternion.equals(idle)).toBe(true);
    }
  }
});

it('keeps every planted claw on stone when called from the rim of Twin Falls',async()=>{
  const dragon=await loadDragon(), rig=rigStarwing(dragon,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const point=new Vector3(), home=new Vector3();
  let radius=0;
  for(const heading of [0,Math.PI])for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    const origin=new Vector3(LOOKOUT.x+(LOOKOUT.rx-.65)*Math.cos(a),LOOKOUT.y,LOOKOUT.z+(LOOKOUT.rz-.65)*Math.sin(a));
    const ride=new ValleyFlight(origin,Math.PI,new Set(),home);
    ride.summon(heading);
    ride.approach=1;
    rig.settle(ride,()=>LOOKOUT.y);
    rig.pose(ride,0);
    rig.frame.updateMatrixWorld(true);
    dragon.traverse(mesh=>{
      if(!(mesh instanceof SkinnedMesh))return;
      const skin=mesh.geometry.getAttribute('skinIndex');
      for(let j=0;j<skin.count;j++){
        if(!mesh.skeleton.bones[skin.getX(j)].name.endsWith('Paw'))continue;
        mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
        radius=Math.max(radius,Math.hypot((point.x-LOOKOUT.x)/LOOKOUT.rx,(point.z-LOOKOUT.z)/LOOKOUT.rz));
      }
    });
  }
  expect(radius).toBeGreaterThan(0);
  expect(radius).toBeLessThan(1);
});

it('keeps the departing snout and wings clear of a sprint and banks from the current approach',async()=>{
  const root=await loadDragon(),rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const ride=new ValleyFlight(new Vector3(),0),point=new Vector3();
  ride.summon();
  rig.settle(ride,()=>0);
  for(const approach of [.4,1]){
    ride.approach=approach;
    rig.pose(ride,0);
    const initial=root.quaternion.clone();
    rig.depart(ride);
    rig.updateDeparture(1/60);
    expect(root.quaternion.angleTo(initial)).toBeLessThan(.01);
  }
  let speed=0,distance=0,clearance=Infinity;
  for(let i=0;i<36;i++){
    speed+=(gaitSpeed('Run')-speed)*(1-Math.exp(-20/60));
    distance+=speed/60;
    if(i%2===0){
      rig.frame.updateMatrixWorld(true);
      root.traverse(mesh=>{
        if(!(mesh instanceof SkinnedMesh))return;
        // Sweep the explorer's upright body across every reachable heading.
        for(let j=0;j<mesh.geometry.attributes.position.count;j++){
          mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
          const lateral=Math.max(0,Math.hypot(point.x,point.z)-distance);
          clearance=Math.min(clearance,Math.hypot(lateral,Math.max(0,.29-point.y,point.y-1.61)));
        }
      });
    }
    rig.updateDeparture(1/60);
  }
  expect(clearance).toBeGreaterThan(.29);
});

it('lets Starwing fly off without the rider, clear of the lookout',async()=>{
  const root=await loadDragon(), rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  for(let i=-1;i<8;i++){
    const a=i*Math.PI/4, origin=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
    if(i>=0){
      origin.x+=(LOOKOUT.rx-.65)*Math.cos(a);
      origin.z+=(LOOKOUT.rz-.65)*Math.sin(a);
    }
    const ride=new ValleyFlight(origin,0,new Set(),new Vector3());
    ride.summon();ride.step(1.6,new Set(),false);
    rig.settle(ride,()=>LOOKOUT.y);
    rig.pose(ride,0);
    const start=root.position.clone();
    rig.depart(ride);
    rig.updateDeparture(0);
    expect(root.position.equals(start)).toBe(true);
    for(let j=0;j<22;j++){
      rig.updateDeparture(1/30);
      if(j%2===0)checkDeckClearance(rig.frame);
    }
    expect(root.visible).toBe(true);
    expect(rig.frame.position.equals(origin)).toBe(true);
    expect(root.position.y).toBeGreaterThan(start.y+6);
    rig.updateDeparture(1);
    expect(root.visible).toBe(false);
  }
});

it('transfers the downstroke to the seat while the upper body flexes and the tail trails a bank',async()=>{
  const rig=rigStarwing(await loadDragon(),new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const {scene}=await loadRig('explorer');
  scene.scale.setScalar(1.87/new Box3().setFromObject(scene).getSize(new Vector3()).y);
  const pose=createRidingPose(scene),ride=new ValleyFlight(new Vector3(),0);
  ride.time=5;ride.spread=ride.effort=1;
  const hip=scene.getObjectByName('mixamorigHips')!;
  const head=scene.getObjectByName('mixamorigHead')!;
  const hands=['Left','Right'].map(side=>({bone:scene.getObjectByName('mixamorig'+side+'Hand')!,start:new Vector3()}));
  const point=new Vector3(),heights:number[]=[];
  let offset=0;
  for(let i=0;i<90;i++){
    rig.pose(ride,1/60);
    pose.apply(ride,rig.root.position);
    const y=hip.getWorldPosition(point).y-rig.root.position.y;
    if(!i)offset=y;
    expect(y).toBeCloseTo(offset,5);
    for(const {bone,start} of hands){
      bone.getWorldPosition(point).sub(rig.root.position);
      if(!i)start.copy(point);
      expect(point.distanceTo(start)).toBeLessThan(.01);
    }
    heights.push(head.getWorldPosition(point).y);
    pose.restore();
  }
  // The helmet follows the saddle but absorbs part of its 23 cm travel.
  const travel=Math.max(...heights)-Math.min(...heights);
  expect(travel).toBeGreaterThan(.15);
  expect(travel).toBeLessThan(.22);
  const straight=rigStarwing(await loadDragon(),new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  for(let i=0;i<=90;i++)straight.pose(ride,1/60);
  const yaw=(i:number,dragon=rig)=>dragon.root.getObjectByName('Tail'+i)!.rotation.y;
  ride.bank=.49;
  rig.pose(ride,1/60);
  expect(yaw(0)-yaw(0,straight)).toBeGreaterThan(.015);
  expect(Math.abs(yaw(3)-yaw(3,straight))).toBeLessThan(.001);
  const frozen=yaw(3);
  rig.pose(ride,0);
  expect(yaw(3)).toBe(frozen);
});

it('eases the shoulders, outer wings and seat through changes in climb input',async()=>{
  const root=await loadDragon(),rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const ride=new ValleyFlight(new Vector3(),0);
  const [arm,wrist,tip]=['RArm','RWrist','RTip'].map(name=>root.getObjectByName(name)!.rotation);
  const peak=[0,0,0,0,0], rate=120;
  let last=peak.slice(), velocity=peak.slice();
  for(let frame=1;frame<=rate*8;frame++){
    const t=frame/rate;
    ride.step(1/rate,new Set(t>5&&t<6.2?['KeyW']:t>7&&t<7.8?['KeyS']:[]),false);
    rig.pose(ride,1/rate);
    const pose=[arm.z,wrist.z,tip.z,wrist.y,root.position.y];
    const next=pose.map((x,i)=>(x-last[i])*rate);
    // An abrupt power change produces a spike even if positions are continuous.
    if(t>2.5)next.forEach((v,i)=>peak[i]=Math.max(peak[i],Math.abs(v-velocity[i])*rate));
    last=pose;
    velocity=next;
  }
  // Joint acceleration in rad/s², followed by saddle acceleration in m/s².
  [40,22,14,22,12].forEach((limit,i)=>expect(peak[i]).toBeLessThan(limit));
  expect(peak[0]).toBeGreaterThan(10);
});

it('opens the foreclaws before the hind claws and brakes clear of the deck on approach',async()=>{
  const root=await loadDragon(),rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const fore=root.getObjectByName('LForePaw')!,hind=root.getObjectByName('LHindPaw')!;
  const keys=new Set<string>();
  for(const side of [-1,1]){
    const origin=new Vector3(LOOKOUT.x+side*(LOOKOUT.rx-.65),LOOKOUT.y,LOOKOUT.z);
    const ride=new ValleyFlight(origin,Math.PI,keys,new Vector3());
    ride.summon();
    rig.settle(ride,()=>LOOKOUT.y);
    rig.pose(ride,0);
    for(let i=1;i<=90;i++){
      const before=fore.rotation.x;
      ride.step(1/60,keys,false);
      rig.pose(ride,1/60);
      expect(Math.abs(fore.rotation.x-before)).toBeLessThan(.26);
      if(i===66)expect(fore.rotation.x-hind.rotation.x).toBeGreaterThan(.5);
      if(i>45&&i%3===0)checkDeckClearance(rig.frame);
    }
    expect(hind.rotation.x).toBeCloseTo(0);
  }
});
