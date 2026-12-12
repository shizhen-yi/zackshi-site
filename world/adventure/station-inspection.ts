import * as THREE from 'three';
import {stationFooting, VIRTUALPAD_ENTRY_YAW} from './legacy-landmarks';
import {PLACES, terrainHeight, type PlaceId} from './terrain';

export type ArchiveStation = Exclude<PlaceId, 'beacon'>;

// Survey angles follow the three paths through the canopy. At archive size
// the lens fits the expanded foundation in the portion beside the text.
const FRAMES = {
  virtualpad: {heading: VIRTUALPAD_ENTRY_YAW + Math.PI * 7 / 6, elevation: .36, height: 4.20, halfWidth: 7.4, halfHeight: 5.5},
  zhiji: {heading: 4 - Math.PI / 2, elevation: .365, height: 3.97, halfWidth: 5.0, halfHeight: 4.9},
  painbomber: {heading: 5.8 + Math.PI / 6, elevation: .22, height: 4.57, halfWidth: 5.7, halfHeight: 5.2},
} as const;

const LENS = 58;
const HALF_LENS = Math.tan(THREE.MathUtils.degToRad(LENS / 2));

/** A second viewpoint in the same valley. Walking camera, avatar and time stay put. */
export function createStationInspection(id: ArchiveStation, walk: THREE.PerspectiveCamera, visibleFraction: number, reducedMotion: boolean) {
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
      elapsed = Math.min(1,elapsed + step/.66);
      const t = THREE.MathUtils.smootherstep(elapsed,0,1);
      angle = reducedMotion ? desiredAngle : THREE.MathUtils.damp(angle,desiredAngle,15,step);
      if (Math.abs(desiredAngle-angle)<.001) angle=desiredAngle;
      const visible = THREE.MathUtils.clamp(fraction,.32,1);
      const aspect = width/height;
      const range = 1.4 + Math.max(shot.halfWidth/(HALF_LENS*aspect*visible*.82),shot.halfHeight/(HALF_LENS*.82));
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
      dirty = elapsed<1 || angle!==desiredAngle;
      return true;
    },
  };
}
