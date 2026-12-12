import * as THREE from 'three';
import {TAKEOFF, type ValleyFlight} from './flight';
import {explorerBone} from './explorer-gait';

/** Add the riding pose after the mixer's idle clip. Restore the sampled
 * pose before its next update, even when an animation track is constant. */
export function createRidingPose(model:THREE.Object3D){
  const poses:{bone:THREE.Object3D; base:THREE.Quaternion; delta:THREE.Quaternion}[]=[];
  const add=(name:string, rotation:THREE.Euler)=>{
    const bone=explorerBone(model,name);
    if(bone)poses.push({bone,base:new THREE.Quaternion(),delta:new THREE.Quaternion().setFromEuler(rotation)});
  };

  add('Hips', new THREE.Euler(0.12, 0, 0));
  add('Spine', new THREE.Euler(0.16, 0, 0));
  add('Spine1', new THREE.Euler(0.19, 0, 0));
  add('Spine2', new THREE.Euler(0.14, 0, 0));

  add('LeftUpLeg', new THREE.Euler(-0.78, 0, 0.48));
  add('RightUpLeg', new THREE.Euler(-0.78, 0, -0.48));
  add('LeftLeg', new THREE.Euler(1.26, 0, 0));
  add('RightLeg', new THREE.Euler(1.26, 0, 0));
  add('LeftFoot', new THREE.Euler(-0.26, 0, 0));
  add('RightFoot', new THREE.Euler(-0.26, 0, 0));

  // The idle clip has one arm swinging behind the hip.
  add('LeftArm', new THREE.Euler(-0.84, 0, -0.12));
  add('RightArm', new THREE.Euler(1.24, 0, 0.12));
  add('LeftForeArm', new THREE.Euler(-0.72, 0, 0));
  add('RightForeArm', new THREE.Euler(1.02, 0, 0));
  add('LeftHand', new THREE.Euler(0.12, 0, 0));
  add('RightHand', new THREE.Euler(0.12, 0, 0));

  const turn=new THREE.Quaternion();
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
      for(const {bone,base,delta} of poses){
        base.copy(bone.quaternion);
        bone.quaternion.multiply(turn.identity().slerp(delta,blend));
      }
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
