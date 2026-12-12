import * as THREE from 'three';
import type {ValleyFlight} from './flight';

/** Pose the Blender rig in local space. The wing fingers follow the wrist
 * with a delay. A continuous phase keeps transitions into gliding smooth. */
export function rigStarwing(root:THREE.Group){
  const joint=(name:string)=>root.getObjectByName(name)!;
  const arms=['L','R'].map(side=>[joint(side+'Arm'),joint(side+'Wrist'),joint(side+'Tip')]);
  const tail=[0,1,2,3].map(i=>joint('Tail'+i));
  const neck=joint('Throat'),head=joint('Crown');
  let phase=0;
  root.name='Starwing';
  root.visible=false;
  root.userData.shadowEnvelope={min:[-8,-6,-4],max:[8,7,7]};
  root.traverse(node=>{
    if(node instanceof THREE.SkinnedMesh){
      node.frustumCulled=false;
      node.castShadow=true;
      if(node.material.map)node.material.map.anisotropy=8;
      else node.material.color.set('#ffffff');
    }
  });
  return {root, pose(flight:ValleyFlight,dt:number){
    const {effort,bank,spread,time}=flight;
    phase+=dt*(1.9+effort*3.05);
    root.visible=spread>0;
    root.scale.setScalar(spread);
    root.position.y=.368;
    const beat=.062+.435*effort;
    for(const [index,[arm,wrist,tip]] of arms.entries()){
      const side=index===0?-1:1;
      arm.rotation.z=side*(beat*Math.sin(phase)+.84*(1-spread))-bank*.14;
      wrist.rotation.z=side*(beat*.69*Math.sin(phase-.94)-.09);
      tip.rotation.z=side*(beat*.41*Math.sin(phase-1.62)+.16);
      wrist.rotation.y=side*(-.14*effort*Math.cos(phase)-.36*(1-spread)-.52*Math.max(0,-flight.pitch));
    }
    for(const [i,bone] of tail.entries()){
      bone.rotation.x=.092*Math.cos(time*3-i*.87)+flight.pitch*.13;
      bone.rotation.y=.113*Math.sin(time*2.03-i*.74)+bank*.31;
    }
    neck.rotation.y=bank*.59+.064*Math.sin(time*1.7);
    neck.rotation.x=.04*Math.cos(phase-.1)+.085*effort;
    head.rotation.z=-bank*.68;
    head.rotation.x=-.08*Math.sin(phase-.7)-flight.pitch*.56;
  }};
}
