import * as THREE from 'three';
import type {InstrumentReading} from './types';
import {stationFooting, VIRTUALPAD_ENTRY_YAW} from './legacy-landmarks';
import {PLACES, terrainHeight, type PlaceId} from './terrain';

export type ArchiveStation = Exclude<PlaceId, 'beacon'>;

// Survey angles follow the three paths through the canopy. At archive size
// the lens fits the expanded foundation in the portion beside the text.
const FRAMES = {
  virtualpad: {heading: VIRTUALPAD_ENTRY_YAW + Math.PI - .49, elevation: .36, height: 3.75, halfWidth: 7.4, halfHeight: 5.65},
  zhiji: {heading: .92, elevation: .388, height: 3.69, halfWidth: 5.0, halfHeight: 4.9},
  painbomber: {heading: -.148, elevation: .21, height: 4.12, halfWidth: 5.7, halfHeight: 5.2},
} as const;

const LENS = 48;
const HALF_LENS = Math.tan(THREE.MathUtils.degToRad(LENS / 2));

// Snapshot only the parts touched by a demo. The valley clock stays paused,
// and dismissing the panel restores the exact pose that the visitor left.
function instrumentReadout(root: THREE.Object3D) {
  const tracks = new Map<object, {rest:number; from:number; to:number; write:(value:number)=>void}>();
  function set<K extends string>(part:Record<K,number>, key:K, offset:number) {
    const rest = tracks.get(part)?.rest ?? part[key];
    tracks.set(part, {rest, from:part[key], to:rest+offset, write:value=>{part[key]=value;}});
  }
  const part=(name:string)=>root.getObjectByName(name)!;
  function light(name:string, gain:number) {
    const mesh=part(name) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
    set(mesh.material, "emissiveIntensity", gain);
  }
  return {
    cue(input:InstrumentReading) {
      if(input.id==="zhiji"){
        const arm=part("ZhijiAlidade").rotation;
        // The dial faces the entry path. Take the shorter arc from its idle pose.
        const rest=tracks.get(arm)?.rest ?? arm.y;
        const angle=FRAMES.zhiji.heading+(input.hour===9 ? Math.PI : 0)-rest;
        set(arm,"y",input.hour===null?0:Math.atan2(Math.sin(angle),Math.cos(angle)));
        set(part("ZhijiEcliptic").rotation,"y",input.hour===null ? 0 : input.hour===9 ? .55 : -.55);
        light("ZhijiIndexLine",input.hour===null?0:1.5);
      }else if(input.id==="painbomber"){
        const step=input.seconds===null?0:4-input.seconds;
        set(part("PainbomberInnerRing").rotation,"y",step*Math.PI/6);
        set(part("PainbomberMiddleRing").rotation,"y",-step*Math.PI/8);
        set(part("PainbomberFracturedCrystal").rotation,"y",step*Math.PI/5);
        light("PainbomberExposedFault",step*step*.32);
      }else{
        // From the front, the two outer tablets are the ray and dragon.
        const {ray,dragon,gate}=input;
        const linked=ray===gate && dragon===gate;
        set(part("VirtualPadRuneFragment3").position,"y",(ray-gate)*.18);
        set(part("VirtualPadRuneFragment1").position,"y",(dragon-gate)*.18);
        set(part("VirtualPadRuneFragment2").position,"y",linked ? .67 : 0);
        light("VirtualPadKeyRow1",ray===gate?2.4:0);
        light("VirtualPadKeyRow3",dragon===gate?2.4:0);
        light("VirtualPadGateInlays",linked?2.8:0);
      }
    },
    apply(t:number) {
      for(const track of tracks.values()) track.write(THREE.MathUtils.lerp(track.from,track.to,t));
    },
    restore(){for(const track of tracks.values()) track.write(track.rest);}
  };
}

/** A second viewpoint in the same valley. Walking camera, avatar and time stay put. */
export function createStationInspection(id: ArchiveStation, walk: THREE.PerspectiveCamera, visibleFraction: number, reducedMotion: boolean, model?: THREE.Object3D) {
  const response = model && instrumentReadout(model);
  let progress = 1;
  const shot = FRAMES[id];
  const station = PLACES.find(place => place.id === id)!;
  const target = new THREE.Vector3(station.x, stationFooting(id,station.x,station.z).top + shot.height, station.z);
  const startPosition = walk.position.clone();
  const startRotation = walk.quaternion.clone();
  const camera = walk.clone();
  const sight = new THREE.Matrix4();
  const orientation = new THREE.Quaternion();
  let fraction = visibleFraction;
  let angle: number = shot.heading;
  let desiredAngle = angle;
  let elapsed = reducedMotion ? 1 : 0;
  let foliageDepth = 0;
  let dirty = true;
  let lastWidth = 0, lastHeight = 0;
  return {
    id, camera,
    preview(input:InstrumentReading) {
      if (!response || input.id!==id) return;
      response.cue(input);
      progress=reducedMotion?1:0;
      dirty=true;
    },
    restore:()=>response?.restore(),
    get foliageDepth() { return foliageDepth; },
    resize(nextFraction: number) { fraction = nextFraction; dirty = true; },
    rotate(radians: number) {
      if (!Number.isFinite(radians)) return;
      desiredAngle += radians;
      dirty = true;
    },
    update(dt: number, width: number, height: number) {
      if (width<=0 || height<=0 || (!dirty && width===lastWidth && height===lastHeight)) return false;
      lastWidth=width; lastHeight=height;
      const step = THREE.MathUtils.clamp(dt,0,.08);
      progress = Math.min(1,progress + step/.4);
      response?.apply(THREE.MathUtils.smootherstep(progress,0,1));
      elapsed = Math.min(1,elapsed + step/.66);
      const t = THREE.MathUtils.smootherstep(elapsed,0,1);
      angle = reducedMotion ? desiredAngle : THREE.MathUtils.damp(angle,desiredAngle,15,step);
      if (Math.abs(desiredAngle-angle)<.001) angle=desiredAngle;
      const visible = THREE.MathUtils.clamp(fraction,.32,1);
      const aspect = width/height;
      const range = 2.3 + Math.max(shot.halfWidth/(HALF_LENS*aspect*visible*.82),shot.halfHeight/(HALF_LENS*.82));
      camera.position.set(target.x+Math.sin(angle)*range, target.y+Math.tan(shot.elevation)*range, target.z+Math.cos(angle)*range);
      sight.lookAt(camera.position,target,camera.up);
      orientation.setFromRotationMatrix(sight);
      camera.position.lerp(startPosition,1-t);
      camera.position.y += .48 * Math.sin(t*Math.PI);
      camera.position.y = Math.max(camera.position.y,terrainHeight(camera.position.x,camera.position.z)+.75);
      camera.quaternion.slerpQuaternions(startRotation,orientation,t);
      camera.fov = THREE.MathUtils.lerp(walk.fov,LENS,t);
      // Match the actual clear portion of the native dialog at every size.
      camera.setViewOffset(width,height,width*(1-visible)*.5*t,0,width,height);
      camera.updateMatrixWorld();
      // Clear plants up to the exhibit as we settle, without slicing its base or the ground.
      foliageDepth = camera.position.distanceTo(target) * t;
      dirty = progress<1 || elapsed<1 || angle!==desiredAngle;
      return true;
    },
  };
}
