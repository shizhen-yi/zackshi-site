import {describe,expect,it} from "vitest";
import {advanceJourney,createJourney,journeyDone,planJourneyClearance,requiredJourneyApex,sampleJourney} from "../../world/adventure/journey";
import {PLACES,SOLIDS,SPAWN,terrainHeight} from "../../world/adventure/terrain";

const base=()=>createJourney({duration:2,startCamera:{x:0,y:3,z:8},endCamera:{x:10,y:4,z:0},startTarget:{x:0,y:1,z:0},endTarget:{x:10,y:1,z:-8},startPlayer:{x:0,y:0,z:0},endPlayer:{x:10,y:2,z:-8},apex:12});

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
  it("clamps elapsed and supports pause by not advancing",()=>{
    const state=base();
    const paused=advanceJourney(state,0);
    expect(paused.elapsed).toBe(0);
    expect(journeyDone(advanceJourney(state,3))).toBe(true);
  });
  it("raises the route above an obstacle without changing its baseline",()=>{
    expect(requiredJourneyApex([{u:.25,baseline:5,clearance:15},{u:.75,baseline:7,clearance:4}],8)).toBeCloseTo(15.56,1);
  });
  it("does not let a near-start obstacle hide behind a late arc",()=>{
    const apex=requiredJourneyApex([{u:.01,baseline:2,clearance:5}],1);
    expect(Math.sin(Math.PI*.01)*apex).toBeGreaterThan(3);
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
      for(const sample of samples.slice(1,-1))expect(Math.sin(Math.PI*sample.u)*apex+sample.baseline).toBeGreaterThanOrEqual(sample.clearance-1e-8);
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
    const solid={x:31.21,z:.379,r:.08,height:15};
    // The actual expanded cylinder chord is only about .055m wide, between
    // both coarse and regular terrain samples. Analytic entry/exit is needed.
    expect(Array.from({length:33},(_,i)=>Math.hypot(i*100/32-solid.x,solid.z)).every(d=>d>solid.r+.3)).toBe(true);
    const plan=planJourneyClearance(start,end,()=>0,[solid]);
    expect(plan.apex).toBeGreaterThan(8);
    const u=solid.x/100;
    expect(4+Math.sin(Math.PI*u)*plan.apex).toBeGreaterThan(solid.height+.5);
    expect(plan.samples.some(s=>s.clearance===solid.height+.5)).toBe(true);
  });
});
