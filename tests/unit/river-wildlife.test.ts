import * as THREE from 'three';
import {expect, test} from 'vitest';
import {buildBankSkippers, buildRiverSwifts} from '../../world/adventure/river-wildlife';
import {createSpringFish} from '../../world/adventure/spring-fish';
import {createCanopyGrazers} from '../../world/adventure/canopy-grazer';
import {CANOPY_SPRINGS, RIVER_FORKS} from '../../world/adventure/terrain';

function pose(mesh: THREE.InstancedMesh, index: number) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  return new THREE.Vector3().setFromMatrixPosition(matrix);
}

test('every wildlife vertex has a matching colour and normal before instanced drawing', () => {
  const scene = new THREE.Group(), clock = {value: 0};
  buildRiverSwifts(scene, clock);
  buildBankSkippers(scene, () => 0);
  createCanopyGrazers(scene, () => 0);
  scene.add(createSpringFish(clock, [], () => -1).root);
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const {position, color, normal} = object.geometry.attributes;
    expect(color.count, object.name).toBe(position.count);
    expect(normal.count, object.name).toBe(position.count);
    object.geometry.dispose();
  });
});

test('only nearby fish part, then settle back without snapping across a passing foot', () => {
  const calm = createSpringFish({value: 0}, [], () => -1);
  const disturbed = createSpringFish({value: 0}, [], () => -1);
  const [reference, distant] = calm.root.children as THREE.InstancedMesh[];
  const [pool, other] = disturbed.root.children as THREE.InstancedMesh[];
  const spring = CANOPY_SPRINGS[0];
  const visitor = pool.position.clone();
  visitor.y+=80;
  calm.update(.01);
  disturbed.update(.01,visitor);
  expect(pool.instanceMatrix.array).toEqual(reference.instanceMatrix.array);
  let previous = pose(pool, 0);
  for (let frame=1;frame<=60;frame++) {
    const time=frame/60;
    calm.update(time);
    const target=pose(reference,0);
    visitor.copy(target).add(pool.position);
    visitor.x+=1.5-frame*.05;
    disturbed.update(time,visitor);
    const fish=pose(pool,0);
    if (frame===20) {
      expect(fish.x).toBeLessThan(target.x-.1);
      expect(fish.y).toBeLessThan(target.y);
      expect(pose(pool,9)).toEqual(pose(reference,9));
    }
    expect(fish.distanceTo(previous)).toBeLessThan(.065);
    expect(Math.hypot(fish.x/spring.rx,fish.z/spring.rz)).toBeLessThanOrEqual(.641);
    previous=fish;
  }
  expect(other.instanceMatrix.array).toEqual(distant.instanceMatrix.array);
  const frozen=pool.instanceMatrix.array.slice();
  disturbed.update(1,visitor);
  expect(pool.instanceMatrix.array).toEqual(frozen);
  for(let i=61;i<=120;i++)disturbed.update(i/60);
  calm.update(2);
  expect(pose(pool,0).distanceTo(pose(reference,0))).toBeLessThan(.001);
});

test('a close walker changes only the local low flock, after the landing', () => {
  const group = new THREE.Group(), reference = new THREE.Group();
  const update = buildRiverSwifts(group, {value: 0});
  const referenceUpdate = buildRiverSwifts(reference, {value: 0});
  const flock = group.children[0] as THREE.InstancedMesh;
  const defaultFlock = reference.children[0] as THREE.InstancedMesh;
  const bank = RIVER_FORKS[1](.901);
  const visitor = new THREE.Vector3(bank.x + bank.width, 0, bank.z);

  update(0, .55, 1 / 60, visitor);
  referenceUpdate(0, .55, 1 / 60);
  expect(flock.instanceMatrix.array).toEqual(defaultFlock.instanceMatrix.array);
  for (let frame = 1; frame <= 60; frame++) {
    update(frame / 60, 1, 1 / 60, visitor);
    referenceUpdate(frame / 60, 1, 1 / 60);
  }
  expect(pose(flock, 0).y - pose(defaultFlock, 0).y).toBeGreaterThan(2.9);
  expect(flock.instanceMatrix.array.slice(9 * 16)).toEqual(defaultFlock.instanceMatrix.array.slice(9 * 16));
  expect(flock.geometry.getAttribute('aSwiftEffort').getX(0)).toBeGreaterThan(.8);
  for (let frame = 61; frame <= 480; frame++) {
    update(frame / 60, 1, 1 / 60);
    referenceUpdate(frame / 60, 1, 1 / 60);
  }
  expect(pose(flock, 0).distanceTo(pose(defaultFlock, 0))).toBeLessThan(.01);
});

test('local bank skippers make a bounded hop and settle when the walker stays nearby', () => {
  const group = new THREE.Group();
  const update = buildBankSkippers(group, () => 0);
  const animals = group.children[0] as THREE.InstancedMesh;
  expect(animals.count).toBe(CANOPY_SPRINGS.length * 3 + 4);
  const index = CANOPY_SPRINGS.length * 3;
  update(0, 1 / 60);
  const first = pose(animals, index);
  const visitor = first.clone().add(new THREE.Vector3(-.5, 0, .12));
  let peak = 0, latePeak = 0, tuckedAfterLanding = false;
  const legs = animals.geometry.getAttribute("aJump");
  for (let frame = 1; frame <= 200; frame++) {
    update(frame / 60, 1 / 60, visitor);
    const height = pose(animals, index).y;
    if (height > .6) expect(legs.getX(index)).toBeGreaterThan(.98);
    if (peak > .55 && height < .001) {
      expect(legs.getX(index)).toBeCloseTo(0);
      tuckedAfterLanding = true;
    }
    if (frame <= 65) peak = Math.max(peak, height);
    else latePeak = Math.max(latePeak, height);
  }
  expect(peak).toBeGreaterThan(.55);
  expect(tuckedAfterLanding).toBe(true);
  expect(peak).toBeLessThan(.62);
  expect(latePeak).toBeLessThan(.31);
  expect(pose(animals, index).distanceTo(first)).toBeGreaterThan(.25);
});

test('a startled skipper lands its current hop before launching again',()=>{
  const group=new THREE.Group(),update=buildBankSkippers(group,()=>0);
  const frogs=group.children[0] as THREE.InstancedMesh;
  const matrix=new THREE.Matrix4(),rotation=new THREE.Euler();
  update(1.96,1/60);
  const visitor=pose(frogs,0);
  expect(visitor.y).toBeGreaterThan(.1);
  let landed=false,escaped=false,previous=0;
  for(let i=1;i<=130;i++){
    update(1.96+i/60,1/60,visitor);
    frogs.getMatrixAt(0,matrix);
    const pitch=rotation.setFromRotationMatrix(matrix.extractRotation(matrix),'YXZ').x;
    if(i>1)expect(Math.abs(pitch-previous)).toBeLessThan(.05);
    previous=pitch;
    const y=pose(frogs,0).y;
    if(y<.001)landed=true;
    if(y>.5){expect(landed).toBe(true);escaped=true;}
  }
  expect(escaped).toBe(true);
});

test('river swifts lean into each bend and climb consistently across frame rates',()=>{
  const bank=RIVER_FORKS[1](.901),visitor=new THREE.Vector3(bank.x+bank.width,0,bank.z);
  const sample=(fps:number)=>{
    const group=new THREE.Group(),update=buildRiverSwifts(group,{value:0});
    const flock=group.children[0] as THREE.InstancedMesh, matrix=new THREE.Matrix4();
    for(let i=1;i<=fps/5;i++)update(i/fps,1,1/fps,visitor);
    flock.getMatrixAt(0,matrix);
    return new THREE.Quaternion().setFromRotationMatrix(matrix.extractRotation(matrix));
  };
  expect(sample(30).angleTo(sample(120))).toBeLessThan(.001);
  const group=new THREE.Group(),update=buildRiverSwifts(group,{value:0});
  const flock=group.children[0] as THREE.InstancedMesh,matrix=new THREE.Matrix4();
  for(let i=0;i<24;i++){
    update(i,1,1/60);
    flock.getMatrixAt(0,matrix);
    const inward=new THREE.Vector3(-18,0,-26).sub(pose(flock,0)).setY(0);
    expect(new THREE.Vector3(0,1,0).transformDirection(matrix).dot(inward)).toBeGreaterThan(0);
  }
});

test('fish turn progressively as a foot and a ripple cross their school',()=>{
  const ripple=new THREE.Vector4(0,0,0,0),fish=createSpringFish({value:0},[ripple],()=>-1);
  const pool=fish.root.children[0] as THREE.InstancedMesh,matrix=new THREE.Matrix4();
  const previous=Array.from({length:pool.count},()=>new THREE.Vector3());
  const nose=new THREE.Vector3(),visitor=new THREE.Vector3();
  let peak=0;
  for(let i=0;i<240;i++){
    const t=i/60;
    visitor.copy(pool.position);visitor.x+=2*t-3;
    if(i===85)ripple.set(visitor.x,visitor.z,t,1);
    fish.update(t,visitor);
    previous.forEach((last,j)=>{
      pool.getMatrixAt(j,matrix);
      nose.set(0,0,1).transformDirection(matrix);
      if(i)peak=Math.max(peak,last.angleTo(nose));
      last.copy(nose);
    });
  }
  expect(peak).toBeLessThan(.1);
});
