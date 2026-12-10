import * as THREE from 'three';
import {TRAIL_ROUTES, trailCurve} from './stone-trails';
import {CANOPY_SPRINGS,springDistance,terrainHeight} from './terrain';

function hash(x:number,y:number) {
 const value=Math.sin(x*127.1+y*311.7)*43758.5453;
 return value-Math.floor(value);
}

function valueNoise(x:number,y:number) {
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);
 const a=THREE.MathUtils.lerp(hash(ix,iy),hash(ix+1,iy),sx);
 const b=THREE.MathUtils.lerp(hash(ix,iy+1),hash(ix+1,iy+1),sx);
 return THREE.MathUtils.lerp(a,b,sy);
}

export const GROUND_MASK_RESOLUTION = 512;
export const GROUND_WEATHER_RESOLUTION = 256;
export type GroundMasks = {mask: Uint8Array<ArrayBuffer>; weather: Uint8Array<ArrayBuffer>};

/** Bake vegetation, trail wear and spring moisture before their textures are installed. */
export function prepareGroundMasks(patches: readonly {x:number;z:number;radius:number}[]): GroundMasks {
 const resolution=GROUND_MASK_RESOLUTION,worldSize=180,pixels=new Uint8Array(resolution*resolution);
 for(const patch of patches){
  const cx=(patch.x/worldSize+.5)*resolution,cy=(patch.z/worldSize+.5)*resolution,r=patch.radius/worldSize*resolution;
  for(let y=Math.max(0,Math.floor(cy-r));y<=Math.min(resolution-1,Math.ceil(cy+r));y++)for(let x=Math.max(0,Math.floor(cx-r));x<=Math.min(resolution-1,Math.ceil(cx+r));x++){
   const dx=x-cx,dy=y-cy,angle=Math.atan2(dy,dx);
   const brokenEdge=1+.13*Math.sin(angle*3+patch.x*.21)+.09*Math.sin(angle*7+patch.z*.17);
   const d=Math.hypot(dx,dy)/(r*brokenEdge);
   const grain=.88+.12*Math.sin(x*1.73+y*.91)*Math.sin(y*2.03-x*.57);
   const coverage=THREE.MathUtils.smoothstep(1-d,0,.65)*grain;
   const at=y*resolution+x;pixels[at]=Math.max(pixels[at],Math.round(coverage*255));
  }
 }
 // Bake the same low-frequency mineral variation once instead of evaluating
 // two value-noise fields for every ground fragment.
 // Share the already sampled weather map with a baked trail shoulder mask.
 // It softens vegetation into worn ground without another texture fetch.
 const weatherResolution=GROUND_WEATHER_RESOLUTION,weatherPixels=new Uint8Array(weatherResolution*weatherResolution*4);
 const trailWear=new Float32Array(weatherResolution*weatherResolution);
 for(const route of TRAIL_ROUTES)for(const point of trailCurve(route).getSpacedPoints(180)){
  const cx=(point.x/worldSize+.5)*weatherResolution,cy=(point.z/worldSize+.5)*weatherResolution;
  const r=3.8/worldSize*weatherResolution;
  for(let y=Math.max(0,Math.floor(cy-r));y<=Math.min(weatherResolution-1,Math.ceil(cy+r));y++)for(let x=Math.max(0,Math.floor(cx-r));x<=Math.min(weatherResolution-1,Math.ceil(cx+r));x++){
   const distance=Math.hypot(x-cx,y-cy)/weatherResolution*worldSize;
   const wear=1-THREE.MathUtils.smoothstep(distance,1.25,3.8);
   const at=y*weatherResolution+x;trailWear[at]=Math.max(trailWear[at],wear);
  }
 }
 for(let y=0;y<weatherResolution;y++)for(let x=0;x<weatherResolution;x++){
  const wx=(x/weatherResolution-.5)*worldSize,wz=(y/weatherResolution-.5)*worldSize;
  const broad=valueNoise(wx*.16,wz*.16),fine=valueNoise(wx*.43,wz*.43);
  const weather=THREE.MathUtils.clamp(.5+((broad*2-1)*.65+(fine*2-1)*.35)*.5,0,1);
  const at=y*weatherResolution+x;
  weatherPixels[at*4]=Math.round(weather*255);
  weatherPixels[at*4+1]=Math.round(trailWear[at]*255);
 }
 // Keep the damp bank and the submerged bed in the existing weather sample.
 const pixelsPerMeter=weatherResolution/worldSize;
 for(const spring of CANOPY_SPRINGS){
  const cx=(spring.x/worldSize+.5)*weatherResolution,cz=(spring.z/worldSize+.5)*weatherResolution;
  const rx=spring.rx*pixelsPerMeter*1.18,rz=spring.rz*pixelsPerMeter*1.18;
  for(let y=Math.floor(cz-rz);y<=Math.ceil(cz+rz);y++)for(let x=Math.floor(cx-rx);x<=Math.ceil(cx+rx);x++){
   const wx=(x+.5)/pixelsPerMeter-worldSize*.5,wz=(y+.5)/pixelsPerMeter-worldSize*.5;
   const depth=spring.level-terrainHeight(wx,wz);
   const bankFade=1-THREE.MathUtils.smoothstep(springDistance(wx,wz,spring),.87,1.13);
   const wet=THREE.MathUtils.smoothstep(depth,-.13,.11)*bankFade;
   const offset=(y*weatherResolution+x)*4;
   weatherPixels[offset+2]=Math.round(wet*255);
   weatherPixels[offset+3]=Math.round(255*THREE.MathUtils.smoothstep(depth,.025,.19)*bankFade);
  }
 }
 return {mask:pixels,weather:weatherPixels};
}
