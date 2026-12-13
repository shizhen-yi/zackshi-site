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
  add('Spine2',.12);
  add('Neck',-.25);
  const head=add('Head',-.35);
  for(const side of ['Left','Right']){
    const s=side==='Left'?-1:1;
    add(side+'UpLeg',-1.12,0,s*.87);
    add(side+'Leg',.98);
    add(side+'Foot',.12,0,-s*.75);
    add(side+'Shoulder');
    add(side+'Arm',s*.84,0,1.34,'ZXY');
    add(side+'ForeArm',s*.68,0,.23);
    add(side+'Hand',-s*.12);
  }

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
      // Brace for the climb and look through the turn without rolling
      // the helmet as far as the wings.
      back?.rotateX(seated*ride.pitch*.24);
      head?.rotateY(seated*ride.bank*.72);
      head?.rotateZ(seated*ride.bank*.64);
      applied=true;
    },
    restore(){
      if(!applied)return;
      model.position.copy(rest);
      for(const {bone,base} of poses)bone.quaternion.copy(base);
      applied=false;
    }
  };
}
