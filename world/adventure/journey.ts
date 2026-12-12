export type JourneyPoint = {x:number;y:number;z:number};
export type JourneyState = {
  elapsed:number;
  duration:number;
  startCamera:JourneyPoint;
  endCamera:JourneyPoint;
  startTarget:JourneyPoint;
  endTarget:JourneyPoint;
  startPlayer:JourneyPoint;
  endPlayer:JourneyPoint;
  apex:number;
};

export function createJourney(input:Omit<JourneyState,"elapsed">):JourneyState {
  return {...input,elapsed:0};
}

const clamp01=(value:number)=>Math.max(0,Math.min(1,value));
const smoothstep=(value:number)=>{const t=clamp01(value);return t*t*(3-2*t);};
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;

// Rise before travelling horizontally, so a trunk just off the starting
// mark cannot stretch the whole shot into a nearly vertical aerial view.
const liftTime=.16;
const lift=(phase:number)=>1-Math.cos(Math.PI*phase)**4;
const yaw=(eye:JourneyPoint,aim:JourneyPoint)=>Math.atan2(aim.x-eye.x,aim.z-eye.z);

export function sampleJourney(state:JourneyState, elapsed=state.elapsed) {
  if (elapsed<=0) return {t:0,foliageDepth:0,camera:{...state.startCamera},target:{...state.startTarget},player:{...state.startPlayer}};
  if (elapsed>=state.duration) return {t:1,foliageDepth:0,camera:{...state.endCamera},target:{...state.endTarget},player:{...state.endPlayer}};
  const phase=elapsed/state.duration;
  const t=(1-Math.cos(Math.PI*clamp01((phase-liftTime)/(1-2*liftTime))))/2;
  const arc=state.apex*lift(phase);
  const point=(a:JourneyPoint,b:JourneyPoint,arcAmount:number):JourneyPoint=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)+arc*arcAmount,z:lerp(a.z,b.z,t)});
  const camera=point(state.startCamera,state.endCamera,1),target=point(state.startTarget,state.endTarget,.38);
  // Turn along the shorter arc, glancing into the direction of travel.
  const start=yaw(state.startCamera,state.startTarget);
  const delta=yaw(state.endCamera,state.endTarget)-start;
  const heading=start+Math.atan2(Math.sin(delta),Math.cos(delta))*smoothstep(phase);
  const look=heading+1.32*Math.sin(yaw(state.startCamera,state.endCamera)-heading)*Math.sin(Math.PI*phase)**2;
  const reach=Math.hypot(target.x-camera.x,target.z-camera.z)+arc*.48;
  target.x=camera.x+reach*Math.sin(look);
  target.z=camera.z+reach*Math.cos(look);
  return {t,foliageDepth:Math.min(32,arc*1.45),camera,target,player:point(state.startPlayer,state.endPlayer,.18)};
}

export function advanceJourney(state:JourneyState,dt:number) {
  const elapsed=Math.min(state.duration,state.elapsed+Math.max(0,dt));
  return {...state,elapsed};
}

export function journeyDone(state:JourneyState) { return state.elapsed>=state.duration; }

/**
 * Return the minimum vertical arc needed to clear sampled terrain/solids.
 * `baseline` is the un-lifted camera height at a sample and `clearance` is
 * the highest safe height at that same x/z. Keeping this pure makes the
 * flight planner testable without a renderer or hidden browser state.
 */
export function requiredJourneyApex(
  samples: readonly JourneyClearanceSample[],
  minimum=8,
) {
  return Math.max(minimum,...samples.map(sample=>{
    // Endpoints are already validated. Invert sampleJourney's horizontal
    // easing to test every interior crossing at the time it occurs.
    if(sample.u<=0||sample.u>=1)return 0;
    const phase=liftTime+(1-2*liftTime)*Math.acos(1-2*sample.u)/Math.PI;
    return (sample.clearance-sample.baseline+1)/lift(phase);
  }));
}

export type JourneyClearanceSolid = {x:number;z:number;r:number;height:number};
export type JourneyClearanceSample = {u:number;baseline:number;clearance:number};

/** Plan the camera arc against the actual camera segment, including narrow
 * solid crossings that can fall between regular terrain samples. */
export function planJourneyClearance(
  start:JourneyPoint,
  end:JourneyPoint,
  terrainHeight:(x:number,z:number)=>number,
  solids:readonly JourneyClearanceSolid[],
) {
  const dx=end.x-start.x,dz=end.z-start.z;
  const length=Math.hypot(dx,dz);
  const count=Math.max(1,Math.ceil(length/.35));
  const parameters:number[] = Array.from({length:count+1},(_,index)=>index/count);
  const addParameter=(value:number)=>{if(value>0&&value<1)parameters.push(value);};
  const a=dx*dx+dz*dz;
  if(a>1e-9)for(const solid of solids){
    const radius=Math.max(0,solid.r)+.3;
    const ox=start.x-solid.x,oz=start.z-solid.z;
    const b=2*(ox*dx+oz*dz),c=ox*ox+oz*oz-radius*radius,discriminant=b*b-4*a*c;
    if(discriminant>=0){const root=Math.sqrt(discriminant);const entry=(-b-root)/(2*a),exit=(-b+root)/(2*a);addParameter(entry);addParameter(exit);addParameter((Math.max(0,entry)+Math.min(1,exit))/2);}
  }
  parameters.sort((left,right)=>left-right);
  const unique=parameters.filter((value,index)=>index===0||value-parameters[index-1]>.0001);
  const samples:JourneyClearanceSample[]=unique.map(u=>{
    const x=start.x+dx*u,z=start.z+dz*u,baseline=start.y+(end.y-start.y)*u;
    let clearance=terrainHeight(x,z)+.6;
    for(const solid of solids)if(Math.hypot(x-solid.x,z-solid.z)<=solid.r+.3)clearance=Math.max(clearance,solid.height+.5);
    return {u,baseline,clearance};
  });
  // Longer crossings skim above the crowns even when they miss every trunk.
  const canopy=Math.max(8,Math.min(23,length*.78));
  return {samples,apex:requiredJourneyApex(samples,canopy)};
}
