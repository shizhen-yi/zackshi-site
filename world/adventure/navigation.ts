import {PLACES, type Point} from './places';

// The basin rim remains the safe low-flight boundary. Altitude gradually
// opens a second ring above the mountain shoulders so riders can reach the
// falls and sky gardens without making a low pass through their walls.
export const FLIGHT = {radius:46, outerRadius:88, northRadius:185, floor:26, cruise:35, ceiling:92, duration:42, lift:2.6, landingRange:15};

// A non-station overlook on the twin-falls bridge. It is deliberately kept
// out of PlaceId/discovery state; flight may opt into it as a safe lookout.
export const LOOKOUT = {x:1.5,y:72,z:-121,rx:9.5,rz:4.3,range:22};

// Snap to the long axis of the clear channel between the two waterfalls.
export const facesSkyGardens=(heading:number)=>Math.cos(heading)>.5;

// Authored once so the rendered corner pillars and the walking solver cannot
// drift apart when the overlook proportions change.
export const LOOKOUT_PILLARS = [-1,1].flatMap(side=>[-1,1].map(facing=>({
  x:LOOKOUT.x+side*LOOKOUT.rx*.77,
  z:LOOKOUT.z+facing*LOOKOUT.rz*.61,
  r:.52,
  // Keep the inlaid caps below the sweep of a folded tail.
  height:LOOKOUT.y+.35,
})));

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
