import {describe,expect,it} from "vitest";
import {advanceJourney,createJourney,journeyDone,planJourneyClearance,requiredJourneyApex,sampleJourney} from "../../world/adventure/journey";
import {PLACES,SOLIDS,SPAWN,terrainHeight} from "../../world/adventure/terrain";

const base=()=>createJourney({duration:2,startCamera:{x:0,y:3,z:8},endCamera:{x:10,y:4,z:0},startTarget:{x:0,y:1,z:0},endTarget:{x:10,y:1,z:-8},startPlayer:{x:0,y:0,z:0},endPlayer:{x:10,y:2,z:-8},apex:12});

// Find the rendered camera at a given distance along the segment, without
// reproducing the planner's conversion from distance to time in the test.
function atProgress(state: ReturnType<typeof base>, u:number) {
  let low=0,high=state.duration;
  for(let i=0;i<36;i++){
    const mid=(low+high)/2;
    if(sampleJourney(state,mid).t<u)low=mid;else high=mid;
  }
  return sampleJourney(state,high).camera;
}

describe("continuous atlas journey",()=>{
  it("preserves exact endpoints and takes an elevated arc",()=>{
    const state=base();
    const start=sampleJourney(state,0),middle=sampleJourney(state,1),end=sampleJourney(state,2);
    expect(start.camera).toEqual(state.startCamera);
    expect(start.target).toEqual(state.startTarget);
    expect(end.camera).toEqual(state.endCamera);
    expect(end.target).toEqual(state.endTarget);
    expect(middle.camera.y).toBeGreaterThan(Math.max(state.startCamera.y,state.endCamera.y));
  });
  it("looks along the crossing and releases the foliage mask at both ends",()=>{
    const state=base();
    state.endCamera.z=8;
    state.endTarget.z=0;
    state.apex=23;
    expect(sampleJourney(state,0).foliageDepth).toBe(0);
    expect(sampleJourney(state,state.duration).foliageDepth).toBe(0);
    const {camera,target,foliageDepth}=sampleJourney(state,state.duration/2);
    expect(foliageDepth).toBeGreaterThan(0);
    expect(target.x-camera.x).toBeGreaterThan(10);
    expect(target.y).toBeLessThan(camera.y);
    // Opposing view directions must not collapse into a straight-down shot.
    state.endTarget.z=16;
    for(let i=1;i<60;i++){
      const {camera:eye,target:aim}=sampleJourney(state,state.duration*i/60);
      expect(Math.hypot(aim.x-eye.x,aim.z-eye.z)).toBeGreaterThan(6);
    }
  });
  it("clamps elapsed and supports pause by not advancing",()=>{
    const state=base();
    const paused=advanceJourney(state,0);
    expect(paused.elapsed).toBe(0);
    expect(journeyDone(advanceJourney(state,3))).toBe(true);
  });
  it("raises the route above an obstacle without changing its baseline",()=>{
    const apex=requiredJourneyApex([{u:.25,baseline:5,clearance:15},{u:.75,baseline:7,clearance:4}],8);
    const state=base();
    state.startCamera.y=4;state.endCamera.y=8;
    expect(atProgress({...state,apex},.25).y).toBeCloseTo(16,5);
  });
  it("clears obstacles close to either end without launching the camera skyward",()=>{
    const state=base();
    state.startCamera.y=state.endCamera.y=2;
    for(const u of [.0001,.01,.99,.9999]){
      const apex=requiredJourneyApex([{u,baseline:2,clearance:17}]);
      expect(atProgress({...state,apex},u).y).toBeGreaterThanOrEqual(18-1e-6);
      expect(apex).toBeLessThan(40);
    }
  });
  it("covers every authored Atlas destination over terrain and solid tops",()=>{
    const start={x:SPAWN.x,y:terrainHeight(SPAWN.x,SPAWN.z)+4,z:SPAWN.z+6};
    for(const place of PLACES){
      const end={x:place.x,y:terrainHeight(place.x,place.z+6.5)+4,z:place.z+6.5};
      const samples=Array.from({length:33},(_,index)=>{
        const u=index/32,x=start.x+(end.x-start.x)*u,z=start.z+(end.z-start.z)*u;
        let clearance=terrainHeight(x,z)+2.4;
        for(const solid of SOLIDS)if(Math.hypot(x-solid.x,z-solid.z)<solid.r+1.2)clearance=Math.max(clearance,terrainHeight(solid.x,solid.z)+solid.r+2);
        return {u,baseline:start.y+(end.y-start.y)*u,clearance};
      });
      const apex=requiredJourneyApex(samples);
      const state={...base(),startCamera:start,endCamera:end,apex};
      for(const sample of samples.slice(1,-1))expect(atProgress(state,sample.u).y).toBeGreaterThanOrEqual(sample.clearance+1-1e-6);
    }
  });
  it("catches a narrow solid between regular .35m samples and clears dense flight XYZ",()=>{
    const start={x:0,y:4,z:0},end={x:10,y:4,z:0};
    const solid={x:5,z:0,r:.08,height:9};
    const plan=planJourneyClearance(start,end,()=>0,[solid]);
    expect(plan.samples.some(sample=>sample.u>0.45&&sample.u<0.55)).toBe(true);
    const state=createJourney({duration:2,startCamera:start,endCamera:end,startTarget:{x:0,y:1,z:0},endTarget:{x:10,y:1,z:0},startPlayer:{x:0,y:0,z:0},endPlayer:{x:10,y:0,z:0},apex:plan.apex});
    for(let index=1;index<512;index++){
      const sample=sampleJourney(state,index/512*state.duration);
      const clearance=Math.hypot(sample.camera.x-solid.x,sample.camera.z-solid.z)<=solid.r+.3?solid.height+.5:.6;
      expect(sample.camera.y).toBeGreaterThanOrEqual(clearance-1e-6);
    }
  });
  it("finds a grazing cylinder interval missed by the original 32-step route",()=>{
    const start={x:0,y:4,z:0},end={x:100,y:4,z:0};
    const solid={x:31.21,z:.379,r:.08,height:28};
    // The actual expanded cylinder chord is only about .055m wide, between
    // both coarse and regular terrain samples. Analytic entry/exit is needed.
    expect(Array.from({length:33},(_,i)=>Math.hypot(i*100/32-solid.x,solid.z)).every(d=>d>solid.r+.3)).toBe(true);
    const plan=planJourneyClearance(start,end,()=>0,[solid]);
    expect(plan.apex).toBeGreaterThan(planJourneyClearance(start,end,()=>0,[]).apex);
    const state={...base(),startCamera:start,endCamera:end,apex:plan.apex};
    expect(atProgress(state,solid.x/100).y).toBeGreaterThan(solid.height+.5);
    expect(plan.samples.some(s=>s.clearance===solid.height+.5)).toBe(true);
  });
});
