import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';

import {PLACES, SPAWN} from './places';
export * from './places';

// Spring, mouth, half-width and two bend amplitudes. Resolve each mouth
// once so the water, valley forks and positional sound agree exactly.
function stream(id:number,x:number,z:number,endX:number,endZ:number,width:number,bow:number,curl:number) {
  return [id,x,z,endX+2.5*Math.sin(7.6+id),endZ,width,bow,curl] as const;
}
export const MOUNTAIN_STREAMS = [
  stream(0, -41.1, -130.5, -28, -83, 2.2, 0, 2.1),
  stream(1, 36.2, -157.1, 27, -88, 2.9, -3.6, 2.2),
  stream(2, -51.2, -111.2, -47, -99, 2.1, -1.5, 1.3),
  stream(3, 53.1, -145.2, 55, -109, 2.4, 2.1, 2.1),
  stream(4, -99.1, -99.1, -71, -65, 2.5, .2, -2.2),
  stream(5, .2, -140.3, -8, -97, 2.45, 1.2, 2),
  stream(6, 103.9, -99.1, 84, -73, 2.7, 0, 2.1),
] as const;
export const RAINFOREST_GROVES = [
  [-5.4,25,2], [5.4,23,2.2], [-6.0,16,2.4], [6,16,2.3], [-11,14,2.7], [11,9,2.7],
  [-8,-7,2.4], [8,-4,2.4], [-13,-15,2.1], [13,-12,2.8], [-11,-31,2.3], [8,-33,2.5],
  [28,8,2], [-31,-4,2.1], [-29,12,2.1], [29,-8,2.5],
] as const;
export const ARRIVAL_SPRING = {x:-5.35,z:17.1,rx:3.72,rz:3.78,level:.34} as const;
export const NORTH_LAGOON = {x:7.8,z:-38.2,rx:4.95,rz:3.15,level:-.12} as const;
const northCascade = MOUNTAIN_STREAMS[1];
export const NORTH_FORK = {
 source: {x:northCascade[3],z:northCascade[4]},
 mouth: {x:9.1,z:-39.8},
} as const;

export function northForkAt(t: number) {
 const {source,mouth}=NORTH_FORK;
 const bend=Math.sin(t*Math.PI)*Math.sin(t*11.2-.72)*5.8;
 return {
  x:source.x+(mouth.x-source.x)*t+bend,
  z:source.z+(mouth.z-source.z)*t,
  width:1.65+Math.sin(t*Math.PI)*2.65+.30*Math.sin(t*15),
 };
}

const westCascade=MOUNTAIN_STREAMS[0];
const WEST_FORK = {
 source:{x:westCascade[3],z:westCascade[4]},
 mouth:{x:-15.5,z:-25.5},
} as const;
export function westForkAt(t:number) {
 const {source,mouth}=WEST_FORK;
 const bend=Math.sin(t*Math.PI)*(-12+4.8*Math.sin(t*11));
 return {
  x:source.x+(mouth.x-source.x)*t+bend,
  z:source.z+(mouth.z-source.z)*t,
  width:1.35+1.31*Math.sin(t*Math.PI)+.21*Math.sin(t*17),
 };
}
export const RIVER_FORKS = [northForkAt, westForkAt] as const;

export function riverBankDistance(x:number,z:number) {
 const east=x>0;
 const {source,mouth}=east?NORTH_FORK:WEST_FORK;
 if(z<source.z||z>mouth.z||x < -44||x>44)return Infinity;
 const fork=(east?northForkAt:westForkAt)((z-source.z)/(mouth.z-source.z));
 return Math.abs(x-fork.x)-fork.width;
}
export const CANOPY_SPRINGS = [
  {x:7.7,z:14.5,rx:2.75,rz:3.5,level:1.23},
  {x:-7.7,z:-2,rx:3.55,rz:2.7,level:-.51},
  {x:-15.4,z:-25.5,rx:4.0,rz:3.45,level:.47},
  ARRIVAL_SPRING,
  NORTH_LAGOON,
] as const;
type Spring = typeof CANOPY_SPRINGS[number];

export function springDistance(x: number, z: number, spring: Spring) {
 const dx=(x-spring.x)/spring.rx,dz=(z-spring.z)/spring.rz;
 const magnitude=Math.hypot(dx,dz);
 if (magnitude>2.5) return Infinity;
 const edge=1+(.15*dx+.10*dz+.18*dx*dz)/(1+magnitude*magnitude);
 return magnitude/edge;
}

export function inCanopySpring(x: number,z: number,scale = .91) {
 return CANOPY_SPRINGS.some(spring=>springDistance(x,z,spring)<scale);
}
const erosion = new ImprovedNoise();
// Broad mineral shoulders break up the basin at the scale of a walking person.
// Both physics and the rendered mesh sample this field, including the paths.
const shoulders = [
 [-14,9,1.05,5.8,2.7,-.55], [11,-2,.95,6.4,3.1,.7],
 [-11,-25,.7,5.3,2.8,.2], [-28,8,.85,5.4,3.3,-.35],
 [4,30,.65,6.4,3.4,.4], [31,-13,.75,5.6,3.3,-.7],
 [-10,10,1.25,6.3,3.3,-.48], [13,0,1.10,5.8,3.5,.52],
].map(([cx,cz,height,length,width,angle])=>({
 cx,cz,height,length,width,angle,
 sinAngle:Math.sin(angle),cosAngle:Math.cos(angle),
 lengthSquared:length*length,widthSquared:width*width,
 }));
const geologicalForms = [
 {cx:-24,cz:-17,height:-.78,length:12.5,width:9.2,angle:.28,kind:'basin'},
 {cx:-31,cz:-8,height:.82,length:9.5,width:4.2,angle:.42,kind:'ridge'},
 {cx:29,cz:-20,height:1.02,length:10.5,width:5.8,angle:-.16,kind:'shelf'},
 {cx:17,cz:-29,height:-.42,length:7.4,width:4.8,angle:.72,kind:'hollow'},
 {cx:24,cz:15,height:-.62,length:13.5,width:10.5,angle:-.35,kind:'basin'},
 {cx:32,cz:23,height:.76,length:8.5,width:4.5,angle:.18,kind:'ridge'},
].map(form=>({...form,sinAngle:Math.sin(form.angle),cosAngle:Math.cos(form.angle),lengthSquared:form.length*form.length,widthSquared:form.width*form.width}));
function smoothstep(edge0:number,edge1:number,value:number) {
 const t=Math.max(0,Math.min(1,(value-edge0)/(edge1-edge0)));
 return t*t*(3-2*t);
}
export function groundRelief(x:number,z:number, basinRadius = Math.hypot(x,z)) {
 // Local geology fades out before the outer ridge.
 if (basinRadius >= 58) return 0;
 let relief=0;
 for(const shoulder of shoulders){
  const {cx,cz,height,sinAngle,cosAngle,lengthSquared,widthSquared}=shoulder;
  const dx=x-cx,dz=z-cz,u=dx*cosAngle+dz*sinAngle,v=-dx*sinAngle+dz*cosAngle;
  relief+=height*Math.exp(-(u*u/lengthSquared+v*v/widthSquared));
 }
 for(const form of geologicalForms){
  const dx=x-form.cx,dz=z-form.cz,u=dx*form.cosAngle+dz*form.sinAngle,v=-dx*form.sinAngle+dz*form.cosAngle;
  const envelope=Math.exp(-(u*u/form.lengthSquared+v*v/form.widthSquared)),radius=Math.hypot(dx,dz);
  const coreFade=form.kind==='basin'||form.kind==='hollow'?smoothstep(5.5,8.2,radius):1;
  const edgeFade=form.kind==='basin'?1-smoothstep(17,24,radius):1;
  relief+=form.height*envelope*coreFade*edgeFade;
 }
 // The approach is a shallow pass between asymmetric shoulders. Fade these
 // before the gate foundations; the shared heightfield keeps the processional
 // spurs, vegetation and player on the same continuous surface.
 const approachFade=smoothstep(6,11,z)*(1-smoothstep(22,29,z));
 const leftShoulder=3.05*Math.exp(-((x+10)*(x+10)/(4.5*4.5)+(z-13)*(z-13)/(14*14)));
 const rightShoulder=2.55*Math.exp(-((x-10)*(x-10)/(4*4)+(z-13)*(z-13)/(14*14)));
 relief+=(leftShoulder+rightShoulder)*approachFade;
 const detail=erosion.noise(x*.27,z*.27,17.9)*.22+erosion.noise(x*.57,z*.57,4.1)*.075;
 // Keep the entry level and preserve the broad silhouette beyond the basin.
 const entry=Math.min(1,Math.hypot(x-SPAWN.x,z-SPAWN.z)/4);
 return (relief+detail)*entry*entry*Math.max(0,Math.min(1,(58-basinRadius)/14));
}
export function terrainHeight(x:number,z:number) {
 const r=Math.hypot(x,z);
 const base=.7*Math.sin(x*.12)*Math.cos(z*.11)+.28*Math.sin(z*.27+x*.09);
 const rim=Math.max(0,(r-40)/20);
 let h=base+groundRelief(x,z,r)+Math.min(1.5,rim)*Math.min(1.5,rim)*2.1+(Math.sin(x*.19+z*.14)*1.8+Math.cos(z*.22)*1.4)*Math.min(1,rim);
 if (r>50 && r<86) {
  // A winding inner face and a longer backslope join the distant foothills.
  const angle=Math.atan2(z,x);
  const foot=53.8+1.35*Math.sin(3*angle+.7)+.6*Math.sin(7*angle-1.4);
  const rise=13.5+1.25*Math.sin(2*angle-.35)+.55*Math.sin(5*angle+1.1);
  // Cut stepped buttresses around the perimeter. Both streams retain
  // their original channel and the first 50 metres stay walkable.
  const bank=smoothstep(0,5,riverBankDistance(x,z));
  const fault=erosion.noise(x*.081,z*.081,7.2);
  const split=erosion.noise(x*.24,z*.24,33.6);
  const ledge=Math.max(50.6,foot+bank*(fault*6.8+split*2.1));
  const face=smoothstep(ledge,ledge+3.6,r);
  const bench=smoothstep(ledge+3.8+split,ledge+7.9,r);
  const spur=smoothstep(ledge+6,ledge+11.4+3*fault,r);
  const crown=smoothstep(-.32,.52,erosion.noise(x*.057,z*.057,12.5)+.19*split);
  const rib=erosion.noise(x*.52,z*.52,4.6);
  const exposed=(rise+3.2*split+1.45*rib)*(.63*face+.37*bench)+spur*(1.2+9*crown*crown);
  const channel=rise*smoothstep(foot,foot+7.2,r);
  h+=(channel+bank*(exposed-channel))*(1-smoothstep(66,86,r));
 }
 if(z>NORTH_FORK.source.z&&z<NORTH_FORK.mouth.z&&x>0&&x<40){
  const t=(z-NORTH_FORK.source.z)/(NORTH_FORK.mouth.z-NORTH_FORK.source.z);
  const fork=northForkAt(t);
  const edge=Math.abs(x-fork.x)/fork.width;
  h-=.42*(1-smoothstep(.70,1.54,edge))*smoothstep(0,.11,t)*(1-smoothstep(.89,1,t));
 }
 if(z>WEST_FORK.source.z&&z<WEST_FORK.mouth.z&&x>-42&&x<-12){
  const t=(z-WEST_FORK.source.z)/(WEST_FORK.mouth.z-WEST_FORK.source.z);
  const fork=westForkAt(t);
  const edge=Math.abs(x-fork.x)/fork.width;
  h-=.36*(1-smoothstep(.60,1.47,edge))*smoothstep(0,.13,t)*(1-smoothstep(.85,1,t));
 }
 for (const spring of CANOPY_SPRINGS) {
  if (Math.abs(x-spring.x)>spring.rx*2.25 || Math.abs(z-spring.z)>spring.rz*2.25) continue;
  const d=springDistance(x,z,spring);
  const bank=.105*smoothstep(.59,1.12,d)*(1-smoothstep(1.14,1.72,d));
  const floor=spring.level-.26+.52*smoothstep(.19,1.52,d)+bank;
  h+=(floor-h)*(1-smoothstep(.73,1.93,d));
 }
 for (const place of PLACES) {
  const dx = x-place.x, dz = z-place.z;
  if (Math.abs(dx)>=9.8 || Math.abs(dz)>=9.8) continue;
  const w = 1-Math.min(1,Math.max(0,(Math.hypot(dx,dz)-5.8)/4));
  const smooth = w*w*(3-2*w);
  h = h*(1-smooth)+.15*smooth;
 }
 return h;
}
