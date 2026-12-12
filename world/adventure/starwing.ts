import * as THREE from 'three';
import {FLIGHT, TAKEOFF, type ValleyFlight} from './flight';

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
    // Turn first, then slide the saddle under the leaping rider.
    const {smootherstep}=THREE.MathUtils;
    const inbound=1-smootherstep(flight.approach,0,1);
    const beside=1-smootherstep(time,0,TAKEOFF.seat);
    const reach=1-smootherstep(time,.28,TAKEOFF.seat);
    const turn=1-smootherstep(time,0,.46);
    const perched=time<FLIGHT.lift?1-spread:0;
    const scale=time<FLIGHT.lift?1:spread;
    root.visible=scale>0;
    root.scale.setScalar(scale);
    root.position.set(3.02*beside+1.4*perched+6*inbound,TAKEOFF.saddleY+.4*perched+8*inbound,-2*reach-5*inbound);
    root.rotation.set(-.26*inbound,1.46*turn+.62*inbound,.26*inbound);
    phase+=dt*(1.9+effort*3.05);
    const fold=(1-spread)*(1-inbound);
    // Lower the near wing to let the rider pass over the shoulder.
    const bow=smootherstep(time,.15,.48)*(1-smootherstep(time,.62,1.1));
    const beat=.062+.435*effort;
    for(const [index,[arm,wrist,tip]] of arms.entries()){
      const side=index===0?-1:1;
      arm.rotation.z=side*(beat*Math.sin(phase)+1.09*fold)-bank*.14;
      if(index===0){arm.rotation.z+=.85*bow;arm.rotation.y=-.86*bow;}
      wrist.rotation.z=side*(beat*.69*Math.sin(phase-.94)-.09);
      tip.rotation.z=side*(beat*.41*Math.sin(phase-1.62)+.16);
      wrist.rotation.y=side*(-.14*effort*Math.cos(phase)-.62*fold-.52*Math.max(0,-flight.pitch));
    }
    for(const [i,bone] of tail.entries()){
      // Keep the tip above the stone deck until there is room to swing.
      bone.rotation.x=.092*(1-.8*perched)*Math.cos(phase*.87-i*.87)+flight.pitch*.13;
      bone.rotation.y=.113*Math.sin(phase*.65-i*.74)+bank*.31;
    }
    neck.rotation.y=bank*.59+.064*Math.sin(phase*.7)+.34*beside;
    neck.rotation.x=.04*Math.cos(phase-.1)+.085*effort-.19*beside;
    head.rotation.z=-bank*.68;
    head.rotation.x=-.08*Math.sin(phase-.7)-flight.pitch*.56-.16*beside;
  }};
}
