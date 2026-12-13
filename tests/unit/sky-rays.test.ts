import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {buildSkyRays} from '../../world/adventure/sky-rays';

describe('canopy ray flight',()=>{
  it('aligns the nose with travel and moves the body and membrane together',()=>{
    const parent=new THREE.Group();
    const update=buildSkyRays(parent,{value:0});
    const body=parent.getObjectByName('SkyRayBodies') as THREE.InstancedMesh;
    const wing=parent.getObjectByName('SkyRayWings') as THREE.InstancedMesh;
    const initial=new THREE.Matrix4(), advanced=new THREE.Matrix4(), membrane=new THREE.Matrix4();
    update(0,0,true);
    body.getMatrixAt(0,initial);
    update(.05,.05,true);
    body.getMatrixAt(0,advanced);
    wing.getMatrixAt(0,membrane);
    expect(membrane.elements).toEqual(advanced.elements);
    expect(body.count).toBe(6);
    expect(wing.geometry.getAttribute('aRayFlight').count).toBe(body.count);
    const position=new THREE.Vector3().setFromMatrixPosition(advanced);
    const motion=position.sub(new THREE.Vector3().setFromMatrixPosition(initial)).normalize();
    const nose=new THREE.Vector3(0,0,-1).transformDirection(advanced);
    expect(nose.dot(motion)).toBeGreaterThan(.98);
  });

  it('coasts away from the finale and returns smoothly when exploration resumes',()=>{
    const parent=new THREE.Group(), pose=new THREE.Matrix4();
    const update=buildSkyRays(parent,{value:0});
    const rays=parent.getObjectByName('SkyRayBodies') as THREE.InstancedMesh;
    const x=()=>{rays.getMatrixAt(0,pose);return pose.elements[12];};
    update(0,0,true);
    const arrival=x();
    update(0,.15,false);
    expect(x()-arrival).toBeLessThan(7);
    update(0,2,false);
    expect(x()-arrival).toBeGreaterThan(24);
    update(0,3,true);
    expect(x()-arrival).toBeLessThan(.4);
  });

  it('keeps the upper flock above the beacon sightline and rejoins its usual routes',()=>{
    const parent=new THREE.Group(), pose=new THREE.Matrix4();
    const update=buildSkyRays(parent,{value:0});
    const rays=parent.getObjectByName('SkyRayBodies') as THREE.InstancedMesh;
    const height=(index:number)=>{rays.getMatrixAt(index,pose);return pose.elements[13];};
    update(0,0,true);
    const initial=height(2);
    update(0,1/60,false);
    expect(height(2)-initial).toBeLessThan(.02);
    for(let i=1;i<=1800;i++){
      update(i/30,1/30,false);
      if(i>=195)for(let j=2;j<rays.count;j++)expect(height(j)).toBeGreaterThan(20);
    }
    for(let i=0;i<300;i++)update(0,1/30,true);
    expect(height(2)).toBeCloseTo(initial,2);
  });

  it('keeps thermals below the rider while diving back to the canopy',()=>{
    const parent=new THREE.Group(), pose=new THREE.Matrix4();
    const update=buildSkyRays(parent,{value:0});
    const rays=parent.getObjectByName('SkyRayBodies') as THREE.InstancedMesh;
    const rider=new THREE.Vector3(0,76,-40);
    update(0,10,true,rider);
    let peak=0;
    for(let i=0;i<180;i++){
      rider.y-=.21;
      update(i/30,1/30,true,rider);
      for(let j=2;j<rays.count;j++){
        rays.getMatrixAt(j,pose);
        peak=Math.max(peak,pose.elements[13]);
        expect(pose.elements[13]).toBeLessThan(rider.y-6);
      }
    }
    expect(peak).toBeGreaterThan(60);
  });
});

it('banks toward the canopy orbit and follows the actual sidestep near the explorer',()=>{
  const parent=new THREE.Group(),update=buildSkyRays(parent,{value:0});
  const rays=parent.getObjectByName('SkyRayBodies') as THREE.InstancedMesh;
  const matrix=new THREE.Matrix4(),last=new THREE.Vector3(),visitor=new THREE.Vector3();
  for(let i=0;i<360;i++){
    const t=i/60;
    visitor.set(-2+t*1.6,0,5-t*1.8);
    update(t,1/60,true,i<210?undefined:visitor);
    rays.getMatrixAt(0,matrix);
    const p=new THREE.Vector3().setFromMatrixPosition(matrix);
    if(i<210){
      const inward=new THREE.Vector3(-1.4,p.y,-7.2).sub(p);
      expect(new THREE.Vector3(0,1,0).transformDirection(matrix).dot(inward)).toBeGreaterThan(0);
    }
    if(i>0){
      const nose=new THREE.Vector3(0,0,-1).transformDirection(matrix);
      expect(nose.angleTo(p.clone().sub(last))).toBeLessThan(.03);
    }
    last.copy(p);
  }
});
