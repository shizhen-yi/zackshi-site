import {describe, expect, it} from 'vitest';
import {PerspectiveCamera, Vector3} from 'three';
import {beaconCollisionCylinders, PLACES, SOLIDS, terrainHeight} from '../../world/adventure/terrain';
import {cameraAvatarVisibility, cameraClearanceFraction, perchAngle, recoverCameraBoom, recoverShortCameraBoom, type CameraSolid} from '../../world/adventure/camera-clearance';
import {FINALE_ANCHOR, finaleComposition, setWalkAim, setWalkEye, WALK_CAMERA} from '../../world/adventure/camera-config';

const flat = () => 0;
const solid = (x: number, z: number, r: number, height = 3) => ({x, z, r, height});
const ray = (desired: {x:number;y:number;z:number}, solids: readonly CameraSolid[] = [], ground: (x:number,z:number)=>number = flat) =>
  cameraClearanceFraction({x: 0, y: 1.5, z: 0}, desired, solids, ground);

describe('adventure camera clearance', () => {
  it('frames the perch outside station walls and leaves open ground alone', () => {
    const walls = SOLIDS.flatMap(s => beaconCollisionCylinders(s).map(c => ({...c, height:s.height})));
    expect(perchAngle({x:0,y:0,z:20}, 0, walls)).toBe(0);
    for (const [x,z,yaw] of [[22,-16,Math.PI], [16,15,Math.PI/2], [-17,-17,-Math.PI/2]]) {
      const pivot = {x,y:1.6,z};
      const clearance = (a:number) => cameraClearanceFraction(pivot,
        {x:x+11*Math.sin(a), y:3, z:z+11*Math.cos(a)}, walls, flat);
      expect(clearance(yaw)).toBeLessThan(1);
      expect(clearance(yaw+perchAngle(pivot,yaw,walls))).toBe(1);
    }
  });

  it.each([[801,600],[899,640],[1440,900]])('frames the entire name left of the finale at %dx%d', (width, height) => {
    const view = finaleComposition(width, height, 52);
    const camera = new PerspectiveCamera(view.fov, width / height);
    camera.position.set(view.eyeX, view.eyeY, view.eyeZ);
    camera.lookAt(view.aimX, view.aimY, FINALE_ANCHOR.z);
    camera.updateMatrixWorld();
    const panelLeft = width - Math.min(560, width * .44) - Math.min(68, width * .045);
    for (const dx of [-8.1,8.1]) for (const dy of [-1.5,1.5]) {
      const corner = new Vector3(dx,dy,0).multiplyScalar(view.nameScale).add(FINALE_ANCHOR).project(camera);
      const x = (corner.x + 1) * width / 2;
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(panelLeft);
    }
  });

  it.each([[801,600],[820,760],[900,1024],[1280,720],[1440,900],[1920,1080],[2560,1080]])(
    'keeps the lit ring and its stone base inside the desktop shot at %dx%d', (width,height) => {
      const view=finaleComposition(width,height,WALK_CAMERA.fov);
      const camera=new PerspectiveCamera(view.fov,width/height);
      camera.position.set(view.eyeX,view.eyeY,view.eyeZ);
      camera.lookAt(view.aimX,view.aimY,FINALE_ANCHOR.z);
      camera.updateMatrixWorld();
      const {x,z}=PLACES.find(p=>p.id==="beacon")!;
      const y=terrainHeight(x,z);
      const panel=width-Math.min(560,width*.44)-Math.min(68,width*.045);
      // Silhouettes of the outer torus and circular base in return-beacon.ts.
      for(let i=0;i<32;i++){
        const a=i*Math.PI/16, c=Math.cos(a), s=Math.sin(a);
        for(const point of [new Vector3(x+4.84*c,y+6.7+4.84*s,z), new Vector3(x+4.2*c,y,z+4.2*s)]){
          point.project(camera);
          expect((point.x+1)*width/2).toBeGreaterThan(0);
          expect((point.x+1)*width/2).toBeLessThan(panel);
          expect(Math.abs(point.y)).toBeLessThan(1);
        }
      }
    });

  it.each([WALK_CAMERA.distance, 2.1])('keeps the %.1fm boom above ground while aiming at the canopy', distance => {
    const pivot = {x: 3, y: 1.45, z: -5};
    const level = {x: 0, y: 0, z: 0};
    const eye = {...level};
    const aim = {...level};
    const yaw = .65;
    setWalkEye(level, pivot, yaw, WALK_CAMERA.minimumOrbitPitch, distance, WALK_CAMERA.shoulder);
    setWalkEye(eye, pivot, yaw, WALK_CAMERA.upwardPitchLimit, distance, WALK_CAMERA.shoulder);
    expect(eye).toEqual(level);
    setWalkAim(aim, pivot, yaw, eye, WALK_CAMERA.shoulder, WALK_CAMERA.upwardPitchLimit);
    const elevation = Math.atan2(aim.y - eye.y, Math.hypot(aim.x - eye.x, aim.z - eye.z));
    expect(elevation).toBeGreaterThan(.8);
    expect(cameraClearanceFraction(pivot, eye, [], flat)).toBe(1);
  });

  it('catches a narrow cylinder even when the old coarse samples would miss it', () => {
    const obstacle = solid(.35, 3, .12);
    // The old 12-point algorithm misses this glancing hit even with its .3m padding.
    expect(Array.from({length:12},(_,i)=>Math.hypot(obstacle.x,8*(i+1)/12-obstacle.z)).every(d=>d>=obstacle.r+.3)).toBe(true);
    const fraction = ray({x: 0, y: 1.5, z: 8}, [obstacle]);
    expect(fraction).toBeLessThan(.375);
    expect(fraction).toBeGreaterThan(.35);
  });

  it('ignores an obstacle behind the ray and preserves a clear ray', () => {
    expect(ray({x: 0, y: 1.5, z: 8}, [solid(0, 12, 2)])).toBe(1);
    expect(ray({x: 0, y: 1.5, z: 8}, [solid(0, -4, 2)])).toBe(1);
  });

  it('honours the top cap and allows a camera above a low obstacle', () => {
    expect(ray({x: 0, y: 5, z: 8}, [solid(0, 4, 1, 1)])).toBe(1);
    expect(ray({x: 0, y: .5, z: 8}, [solid(0, 4, 1, 1)])).toBeLessThan(1);
  });

  it('detects a near-wall tangent and an origin already overlapping it', () => {
    expect(ray({x: 0, y: 1.5, z: 8}, [solid(.72, 4, .5)])).toBeLessThan(1);
    expect(cameraClearanceFraction({x: 0, y: 1.5, z: 0}, {x: 0, y: 1.5, z: 8}, [solid(0, 0, .5)], flat)).toBe(0);
  });

  it('handles vertical rays and overlapping solids independent of order', () => {
    expect(cameraClearanceFraction({x: 0, y: 3, z: 0}, {x: 0, y: 0, z: 0}, [solid(0, 0, 1, 1)], flat)).toBeLessThan(1);
    const a = [solid(0, 4, 1), solid(0, 4, .3, 1)];
    const b = [...a].reverse();
    expect(ray({x: 0, y: 1.5, z: 8}, a)).toBeCloseTo(ray({x: 0, y: 1.5, z: 8}, b), 8);
  });

  it('refines terrain contact and returns the avatar visibility endpoints', () => {
    const hill = (x: number) => x > 1.15 ? 2 : 0;
    expect(ray({x: 2, y: 1.5, z: 0}, [], hill)).toBeLessThan(1);
    expect(cameraAvatarVisibility(.85)).toBe(0);
    expect(cameraAvatarVisibility(2.1)).toBe(1);
    expect(cameraAvatarVisibility(1.475)).toBeCloseTo(.5, 6);
    expect(cameraAvatarVisibility(Number.NaN)).toBe(0);
  });

  it('finds a safe lateral boom around a tall wall', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 2.3, z: 6};
    const wall = [solid(0, 3, 1.15, 2.5)];
    const base = cameraClearanceFraction(origin, desired, wall, flat);
    const recovered = recoverCameraBoom(origin, desired, wall, flat);
    expect(base).toBeLessThan(.4);
    expect(Math.abs(recovered.x)).toBeGreaterThan(.1);
    expect(Math.hypot(recovered.x - origin.x, recovered.y - origin.y, recovered.z - origin.z)).toBeGreaterThanOrEqual(2.1);
    expect(cameraClearanceFraction(origin, recovered, wall, flat)).toBeGreaterThan(.98);
  });

  it('does not invent a recovery when the camera origin is already inside a solid', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 2.3, z: 6};
    expect(recoverCameraBoom(origin, desired, [solid(0, 0, 1.5, 4)], flat)).toEqual(desired);
  });

  it('keeps a usable boom around a nearby wall when a shoulder arc is clear', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 2.3, z: 7};
    const wall = [solid(0, 1, .2, 4)];
    const recovered = recoverCameraBoom(origin, desired, wall, flat);
    const recoveredLength = Math.hypot(recovered.x - origin.x, recovered.y - origin.y, recovered.z - origin.z);
    expect(recoveredLength).toBeGreaterThanOrEqual(2.1);
    expect(cameraClearanceFraction(origin, recovered, wall, flat)).toBe(1);
    expect(Math.abs(recovered.x)).toBeGreaterThan(.1);
  });

  it('tries a lateral shoulder arc before accepting a short boom', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 1.5, z: 6};
    const wall = [solid(1, 2.3, 1.2)];
    const recovered = recoverCameraBoom(origin, desired, wall, flat);
    const length = Math.hypot(recovered.x - origin.x, recovered.y - origin.y, recovered.z - origin.z);
    expect(length).toBeGreaterThanOrEqual(2.1);
    expect(Math.abs(recovered.x)).toBeGreaterThan(.1);
    expect(cameraClearanceFraction(origin, recovered, wall, flat)).toBe(1);
  });

  it('mirrors the shoulder choice on mirrored obstacles without changing boom length', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 1.5, z: 6};
    const left = recoverCameraBoom(origin, desired, [solid(1, 2.3, 1.2)], flat);
    const right = recoverCameraBoom(origin, desired, [solid(-1, 2.3, 1.2)], flat);
    expect(left.x * right.x).toBeLessThan(0);
    expect(Math.abs(left.x)).toBeCloseTo(Math.abs(right.x), 6);
    expect(Math.hypot(left.x, left.y-origin.y, left.z)).toBeCloseTo(Math.hypot(right.x, right.y-origin.y, right.z), 6);
  });

  it('uses the original fallback when both lateral sides are obstructed', () => {
    const origin = {x: 0, y: 1.5, z: 0};
    const desired = {x: 0, y: 2.3, z: 7};
    const walls = [solid(0, 1, .2, 4), solid(-2.4, 3.2, 1.5, 4), solid(2.4, 3.2, 1.5, 4)];
    const recovered = recoverCameraBoom(origin, desired, walls, flat);
    const safeLength = Math.hypot(recovered.x, recovered.y - origin.y, recovered.z) * cameraClearanceFraction(origin, recovered, walls, flat);
    expect(safeLength).toBeGreaterThanOrEqual(2.1);
    expect(recovered.y > desired.y || recovered.z < desired.z * .51).toBe(true);
  });

  it('keeps a full short boom on the previously visible shoulder', () => {
    const pivot = {x: 0, y: 1.45, z: 0};
    const wall = [solid(0, 1.12, .68, 3.1)];
    for (const x of [-.56, .56]) {
      const eye = recoverShortCameraBoom(pivot, {x, y: 2.5, z: 1.3}, 0, wall, flat);
      expect(eye).toBeDefined();
      if (!eye) throw new Error('Expected a collision-free camera eye');
      expect(Math.sign(eye.x)).toBe(Math.sign(x));
      expect(Math.hypot(eye.x - pivot.x, eye.y - pivot.y, eye.z - pivot.z)).toBeCloseTo(2.1, 8);
      expect(cameraClearanceFraction(pivot, eye, wall, flat)).toBe(1);
    }
  });

  it('keeps normal retraction available if every short boom is obstructed', () => {
    const pivot = {x: 0, y: 1.45, z: 0};
    const obstacle = [solid(0, 0, 3, 7)];
    expect(recoverShortCameraBoom(pivot, {x: 0, y: 1.45, z: 2.1}, 0, obstacle, flat)).toBeUndefined();
  });

  it('keeps both reported near-console regressions collision-safe', () => {
    const solidConsole = [solid(24, 15, 5.7, 3.965)];
    for (const point of [{x: 19.073, y: .147, z: 11.507}, {x: 21.75, y: .105, z: 8.708}]) {
      const origin = {x: point.x, y: point.y + 1.45, z: point.z};
      const desired = {x: point.x, y: origin.y + Math.sin(WALK_CAMERA.pitch) * WALK_CAMERA.distance, z: point.z + WALK_CAMERA.distance};
      const recovered = recoverCameraBoom(origin, desired, solidConsole, flat);
      const boom = Math.hypot(recovered.x-origin.x,recovered.y-origin.y,recovered.z-origin.z);
      expect(cameraClearanceFraction(origin, recovered, solidConsole, flat)).toBe(1);
      expect(boom).toBeGreaterThanOrEqual(2.1);
      expect(Math.hypot(recovered.x-origin.x,recovered.z-origin.z)).toBeGreaterThan(2.1);
      expect(recovered.y).toBeLessThanOrEqual(desired.y + .001);
    }
  });
});
