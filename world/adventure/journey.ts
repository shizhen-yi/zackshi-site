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

export function sampleJourney(state:JourneyState, elapsed=state.elapsed) {
  const t=smoothstep(elapsed/state.duration);
  if (elapsed<=0) return {t:0,camera:{...state.startCamera},target:{...state.startTarget},player:{...state.startPlayer}};
  if (elapsed>=state.duration) return {t:1,camera:{...state.endCamera},target:{...state.endTarget},player:{...state.endPlayer}};
  const arc=Math.sin(Math.PI*t)*state.apex;
  const point=(a:JourneyPoint,b:JourneyPoint,arcAmount:number):JourneyPoint=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)+arc*arcAmount,z:lerp(a.z,b.z,t)});
  return {t,camera:point(state.startCamera,state.endCamera,1),target:point(state.startTarget,state.endTarget,.42),player:point(state.startPlayer,state.endPlayer,.18)};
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
  samples: readonly {u:number;baseline:number;clearance:number}[],
  minimum=8,
) {
  return Math.max(minimum,...samples.map(sample=>{
    const arc=Math.sin(Math.PI*Math.max(0,Math.min(1,sample.u)));
    // Endpoints are the already validated camera poses. Every interior
    // crossing, including one very close to an endpoint, still needs clearance.
    return sample.u<=0||sample.u>=1?0:Math.max(0,(sample.clearance-sample.baseline+1)/arc);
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
  return {samples,apex:requiredJourneyApex(samples)};
}
