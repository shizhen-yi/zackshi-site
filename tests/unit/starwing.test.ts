import {readFileSync} from 'node:fs';
import {Group, Mesh, MeshBasicMaterial, PlaneGeometry, SkinnedMesh, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect, it, vi} from 'vitest';
import {LOOKOUT,LOOKOUT_PILLARS} from '../../world/adventure/navigation';
import {ValleyFlight} from '../../world/adventure/flight';
import {rigStarwing} from '../../world/adventure/starwing';

async function loadDragon(): Promise<Group> {
  // Decode the real skeleton and skin weights without requiring a GPU.
  vi.stubGlobal('self',globalThis);
  vi.stubGlobal('createImageBitmap',async()=>({width:1,height:1}));
  try {
    const file=readFileSync('public/models/adventure/starwing.glb');
    return (await new GLTFLoader().parseAsync(new Uint8Array(file).buffer,'')).scene;
  } finally {
    vi.unstubAllGlobals();
  }
}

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
    root.updateMatrixWorld(true);
    for(const paw of claws.values()){
      const y=Math.min(...paw.map(height=>height()));
      if(!frame)expect(y).toBeCloseTo(0,2);
      expect(y).toBeGreaterThanOrEqual(0);
      if(frame===30)expect(y).toBeGreaterThan(.15);
    }
  }
});

it('banks clear of the lookout at full size while the rider dismounts',async()=>{
  const root=await loadDragon(), rig=rigStarwing(root,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const player=new Group(), point=new Vector3(), keys=new Set<string>();
  player.add(root);
  const meshes:SkinnedMesh[]=[];
  root.traverse(mesh=>{if(mesh instanceof SkinnedMesh)meshes.push(mesh);});
  expect(meshes.length).toBeGreaterThan(0);
  for(const altitude of [82,92]){
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    ride.time=16;ride.spread=1;ride.position.set(LOOKOUT.x,altitude,LOOKOUT.z+16);
    expect(ride.landOnBridge()).toBe(true);
    let lowest=Infinity, postGap=Infinity;
    for(let i=0;i<150;i++){
      if(ride.step(1/30,keys,false))break;
      rig.pose(ride,1/30);
      if(!ride.dismount)continue;
      expect(root.scale.toArray()).toEqual([1,1,1]);
      player.position.copy(ride.position);
      player.rotation.set(ride.pitch,ride.yaw,ride.bank,'YXZ');
      player.updateMatrixWorld(true);
      for(const mesh of meshes)for(let j=0;j<mesh.geometry.attributes.position.count;j++){
        mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
        if(Math.abs(point.x-LOOKOUT.x)>LOOKOUT.rx||Math.abs(point.z-LOOKOUT.z)>LOOKOUT.rz)continue;
        lowest=Math.min(lowest,point.y-LOOKOUT.y);
        if(point.y<LOOKOUT_PILLARS[0].height)for(const post of LOOKOUT_PILLARS){
          postGap=Math.min(postGap,Math.hypot(point.x-post.x,point.z-post.z)-post.r);
        }
      }
    }
    expect(lowest).toBeGreaterThan(0);
    expect(postGap).toBeGreaterThan(0);
    expect(ride.seated).toBe(0);
    expect(root.position.x).toBeGreaterThan(15);
  }
});

it('keeps every planted claw on stone when called from the rim of Twin Falls',async()=>{
  const dragon=await loadDragon(), rig=rigStarwing(dragon,new Mesh(new PlaneGeometry(),new MeshBasicMaterial()));
  const player=new Group(), point=new Vector3(), home=new Vector3();
  player.add(dragon);
  let radius=0;
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    player.position.set(LOOKOUT.x+(LOOKOUT.rx-.65)*Math.cos(a),LOOKOUT.y,LOOKOUT.z+(LOOKOUT.rz-.65)*Math.sin(a));
    const ride=new ValleyFlight(player.position,Math.PI,new Set(),home);
    player.rotation.y=ride.yaw;
    rig.settle(ride,()=>LOOKOUT.y);
    rig.pose(ride,0);
    player.updateMatrixWorld(true);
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
