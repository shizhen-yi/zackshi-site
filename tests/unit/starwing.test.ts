import {readFileSync} from 'node:fs';
import {Group, Mesh, MeshBasicMaterial, PlaneGeometry, SkinnedMesh, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect, it, vi} from 'vitest';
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
  rig.settle(ride.origin,ride.yaw,()=>0);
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
