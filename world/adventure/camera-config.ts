import {PerspectiveCamera, Vector3} from 'three';
import type {CameraPoint} from './camera-clearance';

/** Shared by exploration, restart and the final frame of the gravity prologue. */
export const WALK_CAMERA = {
  fov:60, sprintFov:64, pitch:.08, distance:9.0, aimHeight:1.45, shoulder:1.65,
  minimumOrbitPitch:.04, upwardPitchLimit:-.85,
} as const;
export const PROLOGUE_FOV = 52;

export function setWalkEye(out: CameraPoint, pivot: CameraPoint, yaw: number, pitch: number, distance: number, shoulder: number) {
  const side = Math.min(shoulder, distance * .24);
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  out.x = pivot.x + sin * distance + cos * side;
  out.y = pivot.y + Math.sin(Math.max(pitch, WALK_CAMERA.minimumOrbitPitch)) * distance;
  out.z = pivot.z + cos * distance - sin * side;
}

/** Aim slightly back across the shoulder so a point down the path stays near centre.
 * A wall-retracted boom returns the aim to the player as the explorer fades out. */
export function setWalkAim(out: CameraPoint, pivot: CameraPoint, yaw: number, eye: CameraPoint, shoulder: number, pitch: number = WALK_CAMERA.pitch) {
  const boom = Math.hypot(eye.x - pivot.x, eye.y - pivot.y, eye.z - pivot.z);
  const t = Math.min(1, Math.max(0, (boom - 1.3) / 4));
  const side = Math.min(shoulder, boom * .24) * .72 * t * t * (3 - 2 * t);
  out.x = pivot.x + Math.cos(yaw) * side;
  out.y = pivot.y;
  out.z = pivot.z - Math.sin(yaw) * side;
  const lookUp = WALK_CAMERA.minimumOrbitPitch - pitch;
  if (lookUp > 0) {
    // Tilt the sightline once the boom is level with the shoulder. Keep the
    // same angular response when a rock or wall shortens the camera boom.
    out.y += Math.tan(lookUp) * Math.hypot(out.x - eye.x, out.z - eye.z);
  }
}

export const FINALE_ANCHOR = {x:0,y:14.5,z:-40} as const;

export function finaleComposition(width: number, height: number, fov: number) {
  const aspect=width/height;
  const verticalTan=Math.tan(fov*Math.PI/360);
  const horizontalTan=verticalTan*aspect;
  const stacked=width<=800;
  const portrait=aspect<1;
  // Match the side journal and its breakpoint in shrine-dialogs.css.
  const journalWidth=stacked?0:Math.min(560,width*.44);
  const journalInset=stacked?0:Math.min(68,Math.max(26,width*.045));
  const clearWidth=width-journalWidth-journalInset;
  const gutter=Math.min(56,width*.035);
  const centerNdc=clearWidth/width-1;
  // The higher desktop view clears the palm in front of the ring and
  // puts the last letter against the cliff, just left of the white water.
  const distance=stacked?Math.max(26,15/horizontalTan):Math.max(25.5,19.5/horizontalTan);
  const eyeX=stacked?(portrait?0:2.8):3.6;
  const eyeY=stacked?(portrait?20:10.3):19;
  // Pan by the angle to the anchor plus the desired on-screen offset.
  const yaw=Math.atan2(FINALE_ANCHOR.x-eyeX,distance)-Math.atan(centerNdc*horizontalTan);
  const aimX=eyeX+distance*Math.tan(yaw);
  const aimY=stacked?FINALE_ANCHOR.y-.47*verticalTan*distance:7.8;
  const eyeZ=FINALE_ANCHOR.z+distance;
  const camera=new PerspectiveCamera(fov,aspect);
  camera.position.set(eyeX,eyeY,eyeZ);
  camera.lookAt(aimX,aimY,FINALE_ANCHOR.z);
  camera.updateMatrixWorld();
  const neededLeft=-1+2*gutter/width, neededRight=-1+2*(clearWidth-gutter)/width;
  const corner=new Vector3();
  // The nearer edge widens when the camera pans. Fit the projected bounds
  // against the journal's space, using the full wordmark including grain jitter.
  let lo=0, hi=stacked?1.4:1.18;
  for(let i=0;i<12;i++){
    const scale=(lo+hi)*.5;
    let fits=true;
    for(const x of [-8.1,8.1])for(const y of [-1.5,1.5]){
      corner.set(FINALE_ANCHOR.x+x*scale,FINALE_ANCHOR.y+y*scale,FINALE_ANCHOR.z).project(camera);
      fits&&=corner.x>=neededLeft&&corner.x<=neededRight;
    }
    if(fits)lo=scale;else hi=scale;
  }
  return {width,height,fov,eyeX,eyeY,eyeZ,aimX,aimY,nameScale:lo};
}
