import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {WALK_CAMERA,setWalkEye,setWalkAim} from '../../world/adventure/camera-config';
import {SPAWN,terrainHeight} from '../../world/adventure/terrain';

describe('entry composition',()=>{
 for(const [width,height] of [[1440,900],[390,844]])it(`keeps the explorer and entry arch inside ${width}x${height}`,()=>{
  const ground=terrainHeight(SPAWN.x,SPAWN.z);
  const camera=new THREE.PerspectiveCamera(WALK_CAMERA.fov,width/height,.12,1300);
  const pivot=new THREE.Vector3(SPAWN.x,ground+WALK_CAMERA.aimHeight,SPAWN.z), aim=new THREE.Vector3();
  const shoulder=width>=700?WALK_CAMERA.shoulder:0;
  setWalkEye(camera.position,pivot,0,WALK_CAMERA.pitch,WALK_CAMERA.distance,shoulder);
  setWalkAim(aim,pivot,0,camera.position,shoulder);
  camera.lookAt(aim);camera.updateMatrixWorld();
  const feet=new THREE.Vector3(0,ground,SPAWN.z).project(camera);
  const head=new THREE.Vector3(0,ground+1.87,SPAWN.z).project(camera);
  const archTop=new THREE.Vector3(0,terrainHeight(0,-2)+.03+8.25+3.7+.72,-2).project(camera);
  expect(feet.y).toBeGreaterThan(-.65);expect(head.y).toBeLessThan(.7);
  // The wider walking shot frames the traveller at about 17.6% of the viewport height.
  const heightFraction=(head.y-feet.y)/2;
  expect(heightFraction).toBeGreaterThan(.17);
  expect(heightFraction).toBeLessThan(.19);
  expect(archTop.y).toBeLessThan(.92);
 });

 it('separates the explorer from a work directly ahead across an orbit',()=>{
  const camera=new THREE.PerspectiveCamera(WALK_CAMERA.fov,1440/900,.12,1300);
  const pivot=new THREE.Vector3(10,3.87,11),aim=new THREE.Vector3();
  for(const yaw of [0,Math.PI/2,2.86,-1.85]){
   setWalkEye(camera.position,pivot,yaw,WALK_CAMERA.pitch,WALK_CAMERA.distance,WALK_CAMERA.shoulder);
   setWalkAim(aim,pivot,yaw,camera.position,WALK_CAMERA.shoulder);
   camera.lookAt(aim);camera.updateMatrixWorld();
   const explorer=pivot.clone().project(camera);
   const instrument=pivot.clone().add(new THREE.Vector3(-Math.sin(yaw)*14.5,0,-Math.cos(yaw)*14.5)).project(camera);
   expect(explorer.x).toBeLessThan(-.14);
   expect(Math.abs(instrument.x)).toBeLessThan(.05);
   expect((instrument.x-explorer.x)*720).toBeGreaterThan(80);
  }
 });

 it('recentres on the player when a wall retracts the camera',()=>{
  const pivot=new THREE.Vector3(1,2,3),aim=new THREE.Vector3(),eye=pivot.clone();
  for(const distance of [0,.7,1.29]){
   eye.z=pivot.z+distance;
   setWalkAim(aim,pivot,.4,eye,WALK_CAMERA.shoulder);
   expect(aim.toArray()).toEqual(pivot.toArray());
  }
 });
});
