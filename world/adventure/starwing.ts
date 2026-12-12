import * as THREE from 'three';
import {FLIGHT, TAKEOFF, type ValleyFlight} from './flight';

/** Pose the Blender rig in local space. The wing fingers follow the wrist
 * with a delay. A continuous phase keeps transitions into gliding smooth. */
export function rigStarwing(root:THREE.Group,contact:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>){
  const joint=(name:string)=>root.getObjectByName(name)!;
  const arms=['L','R'].map(side=>[joint(side+'Arm'),joint(side+'Wrist'),joint(side+'Tip')]);
  const legs=['LFore','RFore','LHind','RHind'].map((name,i)=>({
    leg:joint(name),paw:joint(name+'Paw'),x:i%2 ? .74 : -.74,z:i<2 ? -1.16 : .55,ground:0
  }));
  const tail=[0,1,2,3].map(i=>joint('Tail'+i));
  const neck=joint('Throat'),head=joint('Crown'),jaw=joint('Mandible');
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
  const offset=4.24, forward=-.28, facing=1.46;
  // Reuse the explorer's soft shadow for the torso and all four paws in one draw.
  const shade=new THREE.InstancedMesh(contact.geometry,contact.material.clone(),5);
  shade.visible=false;
  shade.rotation.y=facing;
  shade.position.set(offset,0,forward);
  let floor=0;
  return {root,shade,
   // Sample once per summon. Each ankle follows its own patch of ground.
   settle(origin:THREE.Vector3,yaw:number,ground:(x:number,z:number)=>number){
    const x=origin.x+offset*Math.cos(yaw)+forward*Math.sin(yaw);
    const z=origin.z-offset*Math.sin(yaw)+forward*Math.cos(yaw);
    const c=Math.cos(yaw+facing),s=Math.sin(yaw+facing);
    const height=(dx:number,dz:number)=>ground(x+c*dx+s*dz,z-s*dx+c*dz)-origin.y;
    const stamp=new THREE.Matrix4().makeRotationX(-Math.PI/2);
    floor=0;
    for(const [i,foot] of legs.entries()){
      const {x,z}=foot;
      // Two outer tips, pad and rear spur in the authored standing pose.
      const sole=Math.max(height(x-.19,z),height(x+.19,z),height(x,z+.31)-.035,height(x,z+.54)-.107);
      foot.ground=THREE.MathUtils.clamp(sole,-.54,.54);
      floor+=foot.ground/4;
      shade.setMatrixAt(i,stamp.setPosition(x,foot.ground+.045,z+.18));
    }
    shade.setMatrixAt(4,stamp.scale(new THREE.Vector3(1.9,3,1)).setPosition(0,floor+.045,0));
    shade.instanceMatrix.needsUpdate=true;
   },
   pose(flight:ValleyFlight,dt:number){
    const {effort,bank,spread,time,dismount}=flight;
    // Turn first, then slide the saddle under the leaping rider.
    const {smootherstep}=THREE.MathUtils;
    const inbound=1-smootherstep(flight.approach,0,1);
    const beside=1-smootherstep(time,0,TAKEOFF.seat);
    const reach=1-smootherstep(time,.28,TAKEOFF.seat);
    const turn=1-smootherstep(time,0,.46);
    const perched=time<FLIGHT.lift?1-spread:0;
    shade.material.opacity=.82*smootherstep(flight.approach,.72,1)*(1-smootherstep(time,0,.23));
    shade.visible=shade.material.opacity>0;
    root.visible=true;
    // Push off before turning. Keep the toes level until they clear the stone.
    const planted=(1-smootherstep(time,0,.32))*(1-smootherstep(inbound,0,.08));
    const rest=TAKEOFF.saddleY+.4;
    const leap=smootherstep(time,0,.19)*(1-smootherstep(time,.19,.46));
    root.position.set((offset-1.4)*beside+1.4*perched+6*inbound,
      TAKEOFF.saddleY+.4*perched+(1.082+floor-rest)*(1-smootherstep(time,.24,.59))+.39*leap+8*inbound,
      (forward+2)*(1-smootherstep(time,0,.29))-2*reach-5*inbound);
    for(const {leg,paw,ground} of legs){
      leg.scale.y=1+THREE.MathUtils.clamp((floor-ground)/.95,-.32,.32)*planted;
      leg.rotation.x=-1.13*(1-planted);
      paw.rotation.x=-leg.rotation.x-2.74*(1-smootherstep(planted,0,.28));
    }
    if(dismount){
      // Lift through the last power stroke, keeping the tail behind the rider.
      const peel=dismount*dismount, sweep=Math.sin(dismount*1.45);
      root.position.set(18*peel,TAKEOFF.saddleY+13*peel+3.5*smootherstep(dismount,.37,.74)-.8*Math.sin(dismount*Math.PI),-4.6*sweep);
      root.rotation.set(.56*sweep,-1.52*sweep,-.58*sweep,'YXZ');
    }else root.rotation.set(-.26*inbound,facing*turn+.62*inbound,.26*inbound,'XYZ');
    phase+=dt*(1.9+effort*3.05);
    const fold=(1-spread)*(1-inbound);
    // Lower the near wing as the rider crosses the shoulder in either direction.
    const bow=smootherstep(time,.15,.48)*(1-smootherstep(time,.62,1.1))
      +.29*smootherstep(dismount,0,.19)*(1-smootherstep(dismount,.2,.49));
    const beat=.062*(1-.78*planted)+.435*effort;
    for(const [index,[arm,wrist,tip]] of arms.entries()){
      const side=index===0?-1:1;
      arm.rotation.z=side*(beat*Math.sin(phase)+1.09*fold)-bank*.14;
      if(index===0){arm.rotation.z+=.85*bow;arm.rotation.y=-.86*bow;}
      wrist.rotation.z=side*(beat*.69*Math.sin(phase-.94)-.09);
      tip.rotation.z=side*(beat*.41*Math.sin(phase-1.62)+.16);
      wrist.rotation.y=side*(-.14*effort*Math.cos(phase)-.62*fold-.09*planted-.52*Math.max(0,-flight.pitch));
    }
    for(const [i,bone] of tail.entries()){
      // Keep the tip above the stone deck until there is room to swing.
      bone.rotation.x=.092*(1-.8*perched)*Math.cos(phase*.87-i*.87)+flight.pitch*.13;
      bone.rotation.y=.113*Math.sin(phase*.65-i*.74)+bank*.31;
    }
    neck.rotation.y=bank*.59+.064*Math.sin(phase*.7)+.06*beside;
    neck.rotation.x=.04*Math.cos(phase-.1)+.085*effort-.24*beside;
    head.rotation.z=-bank*.68;
    head.rotation.x=-.08*Math.sin(phase-.7)-flight.pitch*.56-.19*beside;
    jaw.rotation.x=-.024-.05*effort-.057*planted*(.5+.5*Math.sin(phase*1.4));
  }};
}
