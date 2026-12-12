import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {TRAIL_ROUTES,buildStoneTrail,createPavingSurface,trailCurve} from '../../world/adventure/stone-trails';
import {createTrailInlays} from '../../world/adventure/trail-inlays';
import {createTrailGuidance} from '../../world/adventure/trail-guidance';
import {createTrailWayfinder} from '../../world/adventure/trail-wayfinder';
import {SONAR_MAX_PULSES} from '../../world/adventure/sonar-pulses';
import {PLACES,terrainHeight} from '../../world/adventure/terrain';

describe('tactile trail inlays',()=>{
  it('samples the actual rotated slab outline under a walking step', () => {
    const surface = createPavingSurface();
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.18, .83, -.14));
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(8, 1.4, -4), rotation, new THREE.Vector3(.72, .9, 1.07),
    );
    const center = new THREE.Vector3(0, .065, 0).applyMatrix4(matrix);
    const interior = new THREE.Vector3(-.22, .065, .16).applyMatrix4(matrix);
    const clippedCorner = new THREE.Vector3(.48, .065, .46).applyMatrix4(matrix);
    expect(surface.stoneAt(center.x, center.z)).toBe(false);
    surface.add(matrix);
    matrix.setPosition(100, 0, 100);
    expect(surface.stoneAt(center.x, center.z)).toBe(true);
    expect(surface.stoneAt(interior.x, interior.z)).toBe(true);
    expect(surface.stoneAt(clippedCorner.x, clippedCorner.z)).toBe(false);
    expect(surface.stoneAt(100, 100)).toBe(false);
  });

  it('adds the intake fork connector into the VirtualPad approach',()=>{
    expect(TRAIL_ROUTES.some(route=>route[0][0]===4&&route[0][1]===8&&route.at(-1)?.[0]===8&&route.at(-1)?.[1]===7)).toBe(true);
  });

  it('extends the return-gate spur to a paved stop south of the beacon',()=>{
    const route=TRAIL_ROUTES.at(-1)!;
    expect(route.at(-1)).toEqual([-4,-32]);
    expect(Math.hypot(route.at(-1)![0]-(-4),route.at(-1)![1]-(-38))).toBeCloseTo(6);
  });

  it('emits mounts from retained centre slabs above the actual trail surface',()=>{
    const parent=new THREE.Group();parent.userData.extraTextures=[];parent.userData.stoneMap=new THREE.Texture();parent.userData.stoneNormal=new THREE.Texture();parent.userData.stoneArm=new THREE.Texture();
    const slabs:THREE.Matrix4[]=[];
    const mounts=buildStoneTrail(parent,trailCurve(TRAIL_ROUTES[0]).points,2.35,undefined,m=>slabs.push(m.clone()));
    expect(mounts.length).toBeGreaterThan(4);
    expect(mounts.every(point=>point.position.y>terrainHeight(point.position.x,point.position.z)+.06)).toBe(true);
    const paving=parent.children.find(child=>child instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
    paving.geometry.computeBoundingBox();
    const crest=paving.geometry.boundingBox!.max.y;
    for(const mount of mounts){
      const top=new THREE.Vector3(0,crest,0);
      expect(slabs.some(matrix=>top.clone().applyMatrix4(matrix).distanceTo(mount.position)<1e-6)).toBe(true);
    }
    const pulseData=Array.from({length:SONAR_MAX_PULSES},()=>new THREE.Vector4(0,0,-1,0));
    const mesh=createTrailInlays(parent,mounts,pulseData);
    expect(mesh.count).toBe(mounts.length);
    expect(mesh.geometry.getAttribute('aSelectedTrail').count).toBe(mounts.length);
    expect(mesh.userData.trailAnchorCenters).toHaveLength(mounts.length);
    const normals=mesh.geometry.getAttribute('normal');
    for(let i=0;i<normals.count;i++)expect(normals.getY(i)).toBeGreaterThan(.9);
    parent.updateMatrixWorld(true);
    const first=mounts[0].position;
    const raycaster=new THREE.Raycaster(new THREE.Vector3(first.x,first.y+1,first.z),new THREE.Vector3(0,-1,0));
    expect(raycaster.intersectObject(mesh,false).length).toBeGreaterThan(0);
    mesh.geometry.dispose();(mesh.material as THREE.Material).dispose();
  });

  it('keeps the connector as a gentle authored curve toward VirtualPad',()=>{
    const connector=TRAIL_ROUTES.find(route=>route[0][0]===4&&route.at(-1)?.[0]===8)!;
    const curve=trailCurve(connector);
    expect(connector.length).toBe(3);
    expect(curve.getLength()).toBeGreaterThan(3.5);
    expect(curve.getPointAt(.5).x).toBeGreaterThan(5.5);
  });

  it('relays a scan along the next surveyed fork for fresh and returning players',()=>{
    const parent=new THREE.Group();
    parent.userData.extraTextures=[];
    parent.userData.stoneMap=new THREE.Texture();
    parent.userData.stoneNormal=new THREE.Texture();
    parent.userData.stoneArm=new THREE.Texture();
    const mounts=TRAIL_ROUTES.flatMap((route,i)=>buildStoneTrail(parent,trailCurve(route).points,i===0?2.35:2.15));
    const {root}=createTrailWayfinder(parent);
    const selected=new THREE.InstancedBufferAttribute(new Float32Array(mounts.length),1);
    const distance=new THREE.InstancedBufferAttribute(new Float32Array(mounts.length).fill(-1),1);
    const reply=new THREE.InstancedBufferAttribute(new Float32Array(mounts.length).fill(-1),1);
    const guide=createTrailGuidance(mounts,selected,distance,root.position);
    const lit=()=>mounts.filter((_,i)=>distance.getX(i)>=0);
    guide({x:0,z:20},new Set());
    const selectedAt=(x:number,z:number)=>mounts.some((m,i)=>Math.hypot(m.position.x-x,m.position.z-z)<1&&selected.getX(i)===1);
    expect(selectedAt(7.6,7.2)).toBe(true);
    expect(selectedAt(3.9,6)).toBe(false);
    const westOfFork=(m:typeof mounts[number])=>m.position.z<3 && m.position.x<3;
    const eastOfFork=(m:typeof mounts[number])=>m.position.x>9;
    expect(lit().some(eastOfFork)).toBe(true);
    expect(lit().some(westOfFork)).toBe(false);
    const station=PLACES.find(place=>place.id==='virtualpad')!;
    const course=guide.writeReply(station,reply);
    const replyMarks=Array.from(reply.array);
    expect(course).toBeGreaterThan(8);
    expect(mounts.some((mount,index)=>eastOfFork(mount)&&replyMarks[index]>=0)).toBe(true);
    expect(mounts.some((mount,index)=>westOfFork(mount)&&replyMarks[index]>=0)).toBe(false);
    const version=distance.version;
    guide({x:0,z:18},new Set());
    expect(distance.version).toBe(version);
    guide({x:0,z:20},new Set(['virtualpad']));
    expect(selectedAt(7.6,7.2)).toBe(false);
    expect(selectedAt(3.9,6)).toBe(true);
    expect(lit().some(eastOfFork)).toBe(false);
    expect(lit().some(westOfFork)).toBe(true);
    expect(Array.from(reply.array)).toEqual(replyMarks);
    const active=Array.from(distance.array).filter(n=>n>=0);
    expect(Math.min(...active)).toBeLessThan(2);
    expect(Math.max(...active)).toBeLessThanOrEqual(20);

    const archive=PLACES.find(place=>place.id==='zhiji')!;
    const relayedLength=guide.writeReply(archive,reply,{x:24,z:21.5});
    const litFromStation=mounts.filter((_,i)=>reply.getX(i)>=0);
    expect(relayedLength).toBeGreaterThan(30);
    expect(litFromStation.some(m=>m.position.x>18 && m.position.z>12)).toBe(true);
    expect(litFromStation.some(m=>m.position.z<-14)).toBe(true);
    expect(litFromStation.some(m=>m.position.x<2 && m.position.z>15)).toBe(false);
  });
});
