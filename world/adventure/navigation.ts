import {PLACES, type Point} from './terrain';

export const FLIGHT = {radius:46, floor:26, ceiling:48, cruise:35, duration:42, lift:2.6, landingRange:15};

/** The return beacon becomes the objective only after every project is found. */
const returnBeacon=PLACES.find(place=>place.id==='beacon')!;

export function nextObjective(position:Point, found:readonly string[]|ReadonlySet<string>) {
  let target=returnBeacon as typeof PLACES[number];
  let shortest=Infinity;
  for(const place of PLACES){
    if(place.id==='beacon'||('has' in found?found.has(place.id):found.includes(place.id))) continue;
    const dx=place.x-position.x,dz=place.z-position.z;
    const distance=dx*dx+dz*dz;
    if(distance<shortest){shortest=distance;target=place;}
  }
  return target;
}

/** Clockwise bearing from the player's forward direction, in radians. */
export function objectiveBearing(position:Point, target:Point, cameraYaw:number) {
  return Math.atan2(target.x-position.x,position.z-target.z)+cameraYaw;
}
