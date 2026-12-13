import * as THREE from 'three';
import {LOOKOUT} from './navigation';
import {FLIGHT, TAKEOFF, type ValleyFlight} from './flight';

// Round the wrist reversal through neutral, keeping the full sweep outside it.
function positiveBend(value:number,width:number){
  if(value>=width)return value;
  return value<=-width?0:(value+width)**2/(4*width);
}

/** Pose the Blender rig in local space. The wing fingers follow the wrist
 * with a delay. A continuous phase keeps transitions into gliding smooth. */
export function rigStarwing(root:THREE.Group,contact:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>){
  const joint=(name:string)=>root.getObjectByName(name)!;
  const arms=['L','R'].map(side=>[joint(side+'Arm'),joint(side+'Wrist'),joint(side+'Tip')]);
  const legs=['LFore','RFore','LHind','RHind'].map((name,i)=>({
    leg:joint(name),paw:joint(name+'Paw'),x:i%2 ? .74 : -.74,z:i<2 ? -1.16 : .55,ground:0
  }));
  const tail=[0,1,2,3].map(i=>({bone:joint('Tail'+i),yaw:0,pitch:0}));
  const neck=joint('Throat'),head=joint('Crown'),jaw=joint('Mandible');
  const lids=root.getObjectByName('Lids');
  let phase=0,blink=0,wristPower=0,tipPower=0;
  root.name='Starwing';
  root.visible=false;
  root.userData.shadowEnvelope={min:[-8,-6,-4],max:[8,7,7]};
  root.traverse(node=>{
    if(node instanceof THREE.SkinnedMesh){
      node.frustumCulled=false;
      node.castShadow=true;
      node.material.roughness=node.material.map ? .63 : .55;
      if(node.material.map)node.material.map.anisotropy=8;
      else node.material.color.set('#ffffff');
    }
  });
  const offset=4.24, forward=-.28, facing=1.46;
  // Reuse the explorer's soft shadow for the torso and all four paws in one draw.
  const shade=new THREE.InstancedMesh(contact.geometry,contact.material.clone(),5);
  shade.visible=false;
  const perch=shade.position.set(offset,0,forward);
  let turnToRider=facing;
  let floor=0;
  // Keep a world transform when the explorer walks away from the waiting dragon.
  const frame=new THREE.Group();
  frame.userData.dynamicShadow=true;
  frame.add(root,shade);
  const exitTurn=new THREE.Quaternion();
  let leaving:ValleyFlight|undefined, away=0;
  return {root,frame,perch,
   depart(ride:ValleyFlight){
    leaving=ride;away=0;
    const side=Math.sign(perch.x);
    exitTurn.setFromEuler(new THREE.Euler(.52,side*.68,-side*.28,'YXZ'));
   },
   hide(){leaving=undefined;root.visible=shade.visible=false;},
   updateDeparture(dt:number){
    if(!leaving)return;
    away+=dt;
    if(away>=1.55)this.hide();
    else this.pose(leaving,dt,away);
   },
   // Turn toward the snout on either side of the terrace. The idle
   // stance leaves the face slightly ahead of the shoulder.
   get greeting(){return Math.atan2(-perch.x,-perch.z)+.48;},
   eyes:lids,
   // Sample once per summon. Each ankle follows its own patch of ground.
   settle({origin,yaw,fromLookout}:ValleyFlight,ground:(x:number,z:number)=>number){
    // For either launch heading, settle on the inward
    // side of the oval, keeping the same reach to the saddle at every edge.
    leaving=undefined;
    blink=-1.1;
    wristPower=tipPower=0;
    for(const link of tail)link.yaw=link.pitch=0;
    perch.set(offset,0,forward);
    turnToRider=facing;
    if(fromLookout){
      const axis=Math.cos(yaw);
      perch.z=THREE.MathUtils.clamp(.78*axis*(LOOKOUT.z-origin.z)+forward,-3.2,3.2);
      perch.x=Math.sqrt(offset*offset+forward*forward-perch.z*perch.z)*(axis*(origin.x-LOOKOUT.x)>0?-1:1);
      const turn=facing+Math.atan2(forward,offset)-Math.atan2(perch.z,perch.x);
      turnToRider=Math.atan2(Math.sin(turn),Math.cos(turn));
    }
    shade.rotation.y=turnToRider;
    const x=origin.x+perch.x*Math.cos(yaw)+perch.z*Math.sin(yaw);
    const z=origin.z-perch.x*Math.sin(yaw)+perch.z*Math.cos(yaw);
    const c=Math.cos(yaw+turnToRider),s=Math.sin(yaw+turnToRider);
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
   pose(flight:ValleyFlight,dt:number,depart=0){
    const {bank,time,dismount}=flight;
    const {smootherstep}=THREE.MathUtils;
    const spread=flight.spread+smootherstep(depart,.19,.69);
    const effort=flight.effort+smootherstep(depart,.11,.33);
    frame.position.copy(flight.position);
    frame.rotation.set(flight.pitch,flight.yaw,bank,'YXZ');
    // Turn first, then slide the saddle under the leaping rider.
    const inbound=1-smootherstep(flight.approach,0,1);
    const beside=1-smootherstep(time,0,TAKEOFF.seat);
    const reach=1-smootherstep(time,.28,TAKEOFF.seat);
    const turn=1-smootherstep(time,0,.46);
    const perched=time<FLIGHT.lift?1-flight.spread:0;
    shade.material.opacity=.82*smootherstep(flight.approach,.72,1)*(1-smootherstep(time+depart,0,.23));
    shade.visible=shade.material.opacity>0;
    root.visible=true;
    // Push off before turning. Keep the toes level until they clear the stone.
    const push=1-smootherstep(time+depart,0,.32);
    const planted=push*smootherstep(flight.approach,.62,.96);
    // Compress, push and extend in sequence. Pin each ankle through compression.
    const crouch=.095*planted*(smootherstep(flight.approach,.87,1)-smootherstep(time+depart,0,.16));
    const rest=TAKEOFF.saddleY+.4;
    const leap=smootherstep(time,0,.19)*(1-smootherstep(time,.19,.46));
    // Clear the four corner caps until the rider starts to climb.
    const clearance=flight.fromLookout?.44*smootherstep(time,.16,.45)*(1-smootherstep(time,.82,1.25)):0;
    const flank=Math.sign(perch.x);
    root.position.set(perch.x*beside+flank*(1.4*(perched-beside)+6*inbound),
      TAKEOFF.saddleY+.4*perched+(1.082+floor-rest)*(1-smootherstep(time,.24,.59))+.39*leap+8*inbound+clearance-crouch,
      (perch.z+2)*(1-smootherstep(time,0,.29))-2*reach-5*inbound);
    for(const {leg,paw,ground,z} of legs){
      leg.scale.y=1+THREE.MathUtils.clamp((floor-ground)/.95,-.32,.32)*planted-crouch/.955;
      // Reach forward first. Uncurl the toes as the legs swing down.
      const reachGround=smootherstep(flight.approach,z<0?.56:.64,z<0?.9:.96);
      const tuck=1-reachGround*(1-smootherstep(time+depart,z<0?0:.05,.32));
      leg.rotation.x=-1.13*tuck;
      paw.rotation.x=-leg.rotation.x-2.74*(1-reachGround*(1-smootherstep(time+depart,z<0?.18:.21,.49)));
    }
    if(dismount){
      // Lift through the last power stroke, keeping the tail behind the rider.
      const peel=dismount*dismount, sweep=Math.sin(dismount*1.45);
      root.position.set(18*peel,TAKEOFF.saddleY+13*peel+3.5*smootherstep(dismount,.37,.74)-.8*Math.sin(dismount*Math.PI),-4.6*sweep);
      root.rotation.set(.56*sweep,-1.52*sweep,-.58*sweep,'YXZ');
    }else root.rotation.set(-.26*inbound,turnToRider*turn+flank*.62*inbound,flank*.26*inbound,'XYZ');
    if(depart){
      const rise=depart*depart, bankAway=smootherstep(depart,.16,.84);
      root.position.x-=flank*6*rise;
      root.position.y+=13*rise;
      root.position.z-=5*rise;
      // A cancelled approach still has pitch and roll. Bank from that
      // pose along the short arc, including across the lookout's yaw seam.
      root.quaternion.slerp(exitTurn,bankAway);
    }
    phase+=dt*(1.9+effort*3.05);
    // The flight clock stands still on the perch. Close over the fixed
    // iris quickly, hold for a beat, then lift the lids more slowly.
    if(lids){
      if(flight.approach===1)blink+=dt;
      if(blink>=.32)blink-=5.6+1.4*Math.sin(phase);
      const closed=smootherstep(blink,0,.09)-smootherstep(blink,.145,.32);
      lids.scale.y=1-.999*closed;
    }
    // Accelerate the downstroke, fold the wrist on recovery, let the neck absorb the lift.
    const pulse=phase+.21*Math.cos(phase)*effort;
    const stroke=pulse+depart*1.4;
    // Move the saddle with the downstroke, leaving navigation and the camera steady.
    const heave=effort*smootherstep(time,TAKEOFF.seat,1.52)*(1-smootherstep(dismount+depart,0,.24));
    root.position.y-=.115*heave*Math.sin(stroke-.62);
    // Brake against the descent. The wrist trails the shoulder and
    // the outer span stays open until the feet take the weight.
    const approach=flight.approach;
    const flare=smootherstep(approach,.31,.61)-smootherstep(approach,.61,.9);
    const catchAir=smootherstep(approach,.41,.71)-smootherstep(approach,.71,1);
    const fold=(1-spread)*smootherstep(approach,.46,.94);
    // Lower the near wing as the rider crosses the shoulder in either direction.
    const bow=smootherstep(time,.15,.48)*(1-smootherstep(time,.62,1.1))
      +.29*smootherstep(dismount,0,.19)*(1-smootherstep(dismount,.2,.49));
    // The outer membrane finishes its stroke after the shoulder levels.
    wristPower=THREE.MathUtils.damp(wristPower,effort,9,dt);
    tipPower=THREE.MathUtils.damp(tipPower,wristPower,9,dt);
    const restBeat=.062*(1-.78*planted);
    const sweep=positiveBend(Math.cos(stroke-.4),.32);
    const dive=positiveBend(-flight.pitch,.055);
    for(const [index,[arm,wrist,tip]] of arms.entries()){
      const side=index===0?-1:1;
      arm.rotation.z=side*((restBeat+.435*effort)*Math.sin(stroke)+1.09*fold+.47*flare)-bank*.14;
      const dip=side===(dismount?-1:-flank)?bow:0;
      arm.rotation.z-=side*.85*dip;
      arm.rotation.y=side*(.86*dip+.21*flare);
      wrist.rotation.z=side*((restBeat+.435*wristPower)*.69*Math.sin(stroke-.94)-.09-.32*catchAir);
      tip.rotation.z=side*((restBeat+.435*tipPower)*.41*Math.sin(stroke-1.62)+.16-.18*catchAir);
      wrist.rotation.y=side*(-.14*wristPower*Math.cos(stroke)-.62*fold+.31*catchAir-.09*planted-.19*wristPower*sweep-.52*dive);
    }
    // Propagate each change of direction down the tail, including the release.
    let yaw=bank, pitch=flight.pitch;
    for(const [i,link] of tail.entries()){
      const {bone}=link;
      yaw=link.yaw=THREE.MathUtils.damp(link.yaw,yaw,10,dt);
      pitch=link.pitch=THREE.MathUtils.damp(link.pitch,pitch,10,dt);
      // Keep the tip above the stone deck until there is room to swing.
      bone.rotation.x=.092*(1-.8*perched)*Math.cos(phase*.87-i*.87)+pitch*.13;
      bone.rotation.y=.113*Math.sin(phase*.65-i*.74)+yaw*.31;
    }
    // Meet the visor on a slope. Share the bend along the neck and
    // release it before the forefeet leave the stone.
    // When the explorer walks away, lift the muzzle before the first stride.
    const release=smootherstep(depart,0,.17);
    const meet=planted*(.025-.31*floor);
    neck.rotation.y=bank*.59+.064*Math.sin(phase*.7)+.06*beside-.34*release*(1-smootherstep(depart,.2,.62));
    neck.rotation.x=.04*Math.cos(phase-.1)+.085*effort-.24*beside+.26*release+meet+.045*planted*Math.sin(phase*.63);
    head.rotation.z=-bank*.68+.095*planted*Math.sin(phase*.56-.8);
    head.rotation.x=-.057*Math.sin(phase-.99)-flight.pitch*.56-.19*beside+.19*release+meet*.82-.026*planted*Math.sin(phase*.63-.45);
    jaw.rotation.x=-.024-.05*effort-.057*planted*(.5+.5*Math.sin(phase*1.4));
  }};
}
