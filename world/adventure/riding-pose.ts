import * as THREE from 'three';
import {TAKEOFF, type ValleyFlight} from './flight';
import {explorerBone} from './explorer-gait';

/** Add the riding pose after the mixer's idle clip. Restore the sampled
 * pose before its next update, even when an animation track is constant. */
export function createRidingPose(model:THREE.Object3D){
  // Build paired targets from the bind pose before the idle clip turns the
  // hips. Adding bends to that clip puts both knees on one side of the saddle.
  const poses:{bone:THREE.Object3D; base:THREE.Quaternion; target:THREE.Quaternion}[]=[];
  const add=(name:string,x=0,y=0,z=0,order:THREE.EulerOrder='XYZ')=>{
    const bone=explorerBone(model,name);
    if(!bone)return;
    const rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z,order));
    poses.push({bone,base:new THREE.Quaternion(),target:bone.quaternion.clone().multiply(rotation)});
    return bone;
  };
  add('Hips');
  add('Spine',.28);
  const back=add('Spine1',.22);
  const chest=add('Spine2',.12);
  add('Neck',-.25);
  const head=add('Head',-.35);
  const arms:{sign:number;arm:THREE.Object3D;elbow:THREE.Object3D}[]=[];
  for(const side of ['Left','Right']){
    const s=side==='Left'?-1:1;
    add(side+'UpLeg',-1.12,0,s*.87);
    add(side+'Leg',.98);
    add(side+'Foot',.12,0,-s*.75);
    add(side+'Shoulder');
    const arm=add(side+'Arm',s*.84,0,1.34,'ZXY');
    const elbow=add(side+'ForeArm',s*.68,0,.23);
    if(arm&&elbow)arms.push({sign:s,arm,elbow});
    add(side+'Hand',-s*.12);
  }

  const sight=new THREE.Vector3(), forward=new THREE.Vector3(0,0,1);
  const glance=new THREE.Quaternion();
  const rest=model.position.clone();
  let applied=false;
  return {
    apply(ride:ValleyFlight,saddle:THREE.Vector3){
      const {time,vault,seated,dismount}=ride;
      const {smootherstep}=THREE.MathUtils;
      const brace=smootherstep(time,0,TAKEOFF.push)*(1-smootherstep(vault,0,.36));
      const blend=seated+.56*brace;
      if(dismount){
        // Push away from the saddle, then settle over the final footfall.
        const leap=4*dismount*(1-dismount)*smootherstep(1-dismount,0,.26);
        model.position.set(rest.x-1.08*leap,rest.y+1.72*leap,rest.z+.95*leap);
      }else{
        const arc=4*vault*(1-vault);
        const rise=seated*(saddle.y-TAKEOFF.saddleY);
        model.position.set(rest.x+seated*saddle.x,rest.y+rise+1.1*arc-.135*brace,rest.z+.8*arc);
      }
      // Keep the hips supported until the rider clears the seat.
      model.position.y+=seated*.087;
      for(const {bone,base,target} of poses){
        base.copy(bone.quaternion);
        bone.quaternion.slerp(target,blend);
      }
      // Absorb the saddle's vertical motion above the hips. Let the shoulders
      // follow the turn while the rider keeps looking along the flight path.
      const load=seated*smootherstep(time,TAKEOFF.seat,1.5)*(1-smootherstep(dismount,0,.2));
      const flex=load*(saddle.y-TAKEOFF.saddleY)*.72;
      const turn=seated*ride.bank;
      back?.rotateX(seated*ride.pitch*.24+flex);
      back?.rotateZ(-turn*.19);
      chest?.rotateY(turn*.32);
      chest?.rotateX(flex*.52);
      // Counter the torso bend at the elbows to keep both hands on the grip.
      for(const {arm,elbow,sign} of arms){
        arm.rotateX(-sign*flex*.26);
        arm.rotateZ(-flex*.31);
        elbow.rotateX(sign*flex*2.8);
      }
      head?.rotateX(-flex*1.26);
      head?.rotateY(turn*.54);
      head?.rotateZ(turn*.64);
      applied=true;
    },
    // Aim from the visor in head space, after the body has turned.
    // The next mixer update restores the idle pose, so this never accumulates.
    greet(ride:ValleyFlight,eyes?:THREE.Object3D){
      const {smootherstep}=THREE.MathUtils;
      const weight=smootherstep(ride.approach,.58,.98)*(1-smootherstep(ride.time,0,.3));
      if(!head||!eyes||!weight)return;
      eyes.getWorldPosition(sight);
      sight.y-=.12; // The visor sits above the head pivot.
      head.worldToLocal(sight).normalize();
      glance.setFromUnitVectors(forward,sight);
      // Keep some of the authored head motion and limit the turn on approach.
      const angle=forward.angleTo(sight);
      head.quaternion.slerp(glance.premultiply(head.quaternion),weight*Math.min(.8,.48/Math.max(angle,.001)));
    },
    restore(){
      if(!applied)return;
      model.position.copy(rest);
      for(const {bone,base} of poses)bone.quaternion.copy(base);
      applied=false;
    }
  };
}
