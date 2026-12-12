// Keep the chart and interaction bounds independent of the 3D height sampler.
export type Point = {x:number;z:number};
export const PLACES = [
 {id:'painbomber' as const,x:-24,z:-17,radius:5.8,label:'回声之环',en:'THE ECHO CHAMBER',number:'01'},
 {id:'zhiji' as const,x:22,z:-24,radius:5.8,label:'记忆档案馆',en:'THE MEMORY ARCHIVE',number:'02'},
 {id:'virtualpad' as const,x:24,z:15,radius:5.8,label:'双界控制台',en:'THE DUALITY STATION',number:'03'},
 {id:'beacon' as const,x:-4,z:-38,radius:6,label:'归途灯塔',en:'THE RETURN BEACON',number:'04'},
];
export type PlaceId = (typeof PLACES)[number]['id'];
export const SPAWN = {x:0,z:20};

export const WORLD_RADIUS=86;
// The chart intentionally stays focused on the 60 m basin while the larger
// radius is only the final out-of-bounds guard for the terrain mesh.
export const BASIN_CHART_EXTENT = 60;
// Radius is the outer half-length. Depth equals radius on circular stations.
type BeaconFootprint = {r:number; depth:number; height:number; yaw:number};
export const BEACON_FOOTPRINTS:Record<PlaceId,BeaconFootprint> = {
 beacon:{r:4.25,depth:4.25,height:12,yaw:0},
 painbomber:{r:5.64,depth:5.64,height:10.65,yaw:0},
 zhiji:{r:5.10,depth:5.10,height:9.65,yaw:0},
 virtualpad:{r:8.36,depth:3.30,height:10.30,yaw:52*Math.PI/180},
};
export const SOLIDS = PLACES.map(({id,x,z})=>({id,x,z,...BEACON_FOOTPRINTS[id]}));
type Solid = typeof SOLIDS[number];

// Closest point on the centre segment of a stadium. For a round station
// the segment has zero length and the anchor is its centre.
function footprintAxis(x:number,z:number,s:Solid) {
 const half=s.r-s.depth, c=Math.cos(s.yaw), n=-Math.sin(s.yaw);
 const along=Math.max(-half,Math.min(half,(x-s.x)*c+(z-s.z)*n));
 return {x:s.x+c*along,z:s.z+n*along};
}
export function footprintClearance(x:number,z:number,s:Solid) {
 const axis=footprintAxis(x,z,s);
 return Math.hypot(x-axis.x,z-axis.z)-s.depth;
}
const consoleSolid=SOLIDS.find(s=>s.id==='virtualpad')!;
// Keep the original radial interaction and discovery zones, and extend them
// around the two newly elongated ends without changing the HUD's metre count.
export function stationInRange(id:PlaceId|null,point:Point,distance:number,range:number) {
 return distance<range || (id==='virtualpad' && footprintClearance(point.x,point.z,consoleSolid)<range-5.7);
}
export function beaconCollisionCylinders(s:Solid) {
 const half=s.r-s.depth;
 if(!half)return [{x:s.x,z:s.z,r:s.r}];
 const steps=12, spacing=2*half/steps;
 // The overlapping arcs meet at the physical edge between adjacent centres.
 const radius=Math.hypot(s.depth,spacing/2);
 return Array.from({length:steps+1},(_,i)=>{
  const along=-half+i*spacing;
  return {x:s.x+along*Math.cos(s.yaw),z:s.z-along*Math.sin(s.yaw),r:radius};
 });
}
export function constrainMove(x:number,z:number,clearance=.42) {
 const worldDistance=Math.hypot(x,z);
 if(worldDistance>WORLD_RADIUS){x=x/worldDistance*WORLD_RADIUS;z=z/worldDistance*WORLD_RADIUS;}
 for(const solid of SOLIDS){
  const axis=footprintAxis(x,z,solid), dx=x-axis.x, dz=z-axis.z;
  const distance=Math.hypot(dx,dz), contact=solid.depth+clearance;
  if(distance>=contact)continue;
  const nx=distance>.0001?dx/distance:Math.sin(solid.yaw);
  const nz=distance>.0001?dz/distance:Math.cos(solid.yaw);
  x=axis.x+nx*contact; z=axis.z+nz*contact;
 }
 return {x,z};
}
