import {describe,expect,it} from "vitest";
import {PLACES} from "../../world/adventure/terrain";
import {advanceAtlasCircleProgress,TAU} from "../../world/adventure/atlas-progress";

describe("field atlas circle progress",()=>{
  it("completes one circuit of the actual landmarks including the large empty southern arc",()=>{
    const angles=PLACES.map(p=>Math.atan2(p.z,p.x)).sort((a,b)=>a-b);
    let progress={last:angles[0],total:0};
    for(const angle of [...angles.slice(1),angles[0]])progress=advanceAtlasCircleProgress(progress,angle,1);
    expect(progress.total).toBeCloseTo(TAU);
    for(const angle of [...angles.slice(1).reverse(),angles[0]])progress=advanceAtlasCircleProgress(progress,angle,-1);
    expect(progress.total).toBeCloseTo(0);
  });
  it("accumulates signed angular movement and cancels reverse movement",()=>{
    const start={last:0,total:0};
    const forward=advanceAtlasCircleProgress(start,Math.PI*.75);
    const reversed=advanceAtlasCircleProgress(forward,0);
    expect(forward.total).toBeCloseTo(Math.PI*.75);
    expect(reversed.total).toBeCloseTo(0);
  });
  it("handles the signed wrap at the -pi/pi boundary",()=>{
    const result=advanceAtlasCircleProgress({last:Math.PI-.1,total:0},-Math.PI+.1);
    expect(result.total).toBeCloseTo(.2);
  });
});
