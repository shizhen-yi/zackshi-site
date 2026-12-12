import * as THREE from 'three';
import {describe,expect,it} from 'vitest';
import {createTrailWayfinder} from '../../world/adventure/trail-wayfinder';
import {TRAIL_ROUTES,trailCurve} from '../../world/adventure/stone-trails';
import {nextObjective} from '../../world/adventure/navigation';
import {SONAR_SPEED} from '../../world/adventure/sonar-discovery';
import {cameraClearanceFraction} from '../../world/adventure/camera-clearance';
import {stepLocomotion} from '../../world/adventure/locomotion';
import {SPAWN} from '../../world/adventure/terrain';

describe('the first trail instrument',()=>{
  it('sits on the approach shoulder and leaves the authored paving walkable',()=>{
    const {root,collider}=createTrailWayfinder(new THREE.Group());
    const centreline=trailCurve(TRAIL_ROUTES[0]).getSpacedPoints(700);
    const clear=Math.min(...centreline.map(p=>Math.hypot(p.x-collider.x,p.z-collider.z)));
    expect(clear).toBeGreaterThan(collider.r+1.17);
    expect(Math.hypot(root.position.x-SPAWN.x,root.position.z-SPAWN.z)).toBeLessThan(11);
  });

  it('keeps the player outside the dial without pulling the camera overhead',()=>{
    const materials:THREE.Material[]=[];
    const {root,collider}=createTrailWayfinder(new THREE.Group(),[],material=>materials.push(material));
    root.traverse(child=>{if(child instanceof THREE.Mesh)expect(materials).toContain(child.material);});
    expect(new Set(materials).size).toBe(materials.length);
    const groundHeight=()=>collider.height-1.89;
    const position={x:collider.x,y:groundHeight(),z:collider.z-2};
    const walk=stepLocomotion({position,velocityY:0,desiredDxDz:{x:0,z:4},dt:1,groundHeight,
      obstacles:[collider],worldRadius:48,jumpRequested:false});
    expect(walk.position.z).toBeLessThan(collider.z-collider.r);
    const pivot={...walk.position,y:groundHeight()+1.45};
    const eye={...pivot,z:pivot.z+9,y:pivot.y+.72};
    expect(cameraClearanceFraction(pivot,eye,[collider],groundHeight)).toBe(1);
    const wall={...collider,fadesInForeground:false};
    expect(cameraClearanceFraction(pivot,eye,[collider,wall],groundHeight)).toBeLessThan(.1);
  });

  it('projects the physical needle onto the same bearing as the map across discovery and reset',()=>{
    const {root,update}=createTrailWayfinder(new THREE.Group());
    const needle=root.getObjectByName('WayfinderNeedle')!;
    const found=new Set<string>();
    for(const discovered of ['','virtualpad','painbomber','zhiji','reset']){
      if(discovered==='reset')found.clear();else if(discovered)found.add(discovered);
      for(let i=0;i<100;i++)update(SPAWN,found,1/30);
      root.updateMatrixWorld(true);
      const pivot=needle.localToWorld(new THREE.Vector3(0,.012,0));
      const tip=needle.localToWorld(new THREE.Vector3(0,.012,.56));
      const actual=new THREE.Vector2(tip.x-pivot.x,tip.z-pivot.z).normalize();
      const target=nextObjective(SPAWN,[...found]);
      const desired=new THREE.Vector2(target.x-root.position.x,target.z-root.position.z).normalize();
      expect(actual.dot(desired)).toBeGreaterThan(.99999);
    }
  });
  it('folds through daylight, then answers only a wave that reaches the actual pedestal',()=>{
    const wave=new THREE.Vector4(0,0,-1,0);
    const {root,collider,update}=createTrailWayfinder(new THREE.Group(),[wave]);
    const found=new Set<string>();
    const front=root.getObjectByName('WayfinderFrontSight')!;
    const rear=root.getObjectByName('WayfinderRearSight')!;
    update(SPAWN,found,.016,0);
    const stowed=front.rotation.x;
    update(SPAWN,found,.016,.72);
    const unfolding=front.rotation.x;
    update(SPAWN,found,.016,1);
    const atRest=front.rotation.x;
    expect(stowed).toBeLessThan(unfolding);
    expect(unfolding).toBeLessThan(atRest);
    wave.set(SPAWN.x,SPAWN.z,0,.75);
    const arrival=Math.hypot(wave.x-collider.x,wave.y-collider.z)/SONAR_SPEED;
    wave.z=arrival-.001;
    update(SPAWN,found,.016);
    expect(front.rotation.x).toBe(atRest);
    wave.z=arrival+.20;
    update(SPAWN,found,.016);
    expect(front.rotation.x).toBeGreaterThan(atRest);
    expect(rear.rotation.x).toBe(front.rotation.x);

    const sights=root.getObjectByName('WayfinderSights')!;
    const needle=root.getObjectByName('WayfinderNeedle')!;
    for(let angle=0;angle<2*Math.PI;angle+=Math.PI/12){
      needle.rotation.y=angle;
      root.updateMatrixWorld(true);
      expect(new THREE.Box3().setFromObject(sights,true).max.y).toBeLessThanOrEqual(collider.height);
    }
    wave.z=arrival+1.5;
    update(SPAWN,found,.016);
    expect(front.rotation.x).toBe(atRest);
    wave.set(collider.x+60,collider.z,60/SONAR_SPEED+.2,0);
    update(SPAWN,found,.016);
    expect(front.rotation.x).toBe(atRest);
  });

});
