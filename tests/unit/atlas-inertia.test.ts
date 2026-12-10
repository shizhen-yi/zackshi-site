import {describe,expect,it} from "vitest";
import {createAtlasInertia} from "../../world/adventure/atlas-inertia";

describe("atlas inertia",()=>{
  it("keeps the short path when a pointer crosses minus pi",()=>{
    const atlas=createAtlasInertia(Math.PI-.1);
    atlas.begin(Math.PI-.1,0);
    const delta=atlas.move(-Math.PI+.1,16);
    expect(delta).toBeCloseTo(.2,5);
    expect(atlas.state.angle).toBeCloseTo(Math.PI+.1,5);
  });

  it("coasts briefly and settles on the nearest mark",()=>{
    const atlas=createAtlasInertia(0);
    atlas.begin(0,0);atlas.move(.12,16);atlas.end(16);
    expect(Math.abs(atlas.state.velocity)).toBeGreaterThan(1);
    let settled=false;
    for(let i=0;i<120&&!settled;i+=1)settled=atlas.step(1/60,.94).settled;
    expect(settled).toBe(true);
    expect(atlas.state.angle).toBeCloseTo(.94,3);
  });

  it("converges from a far release even when velocity is already zero",()=>{
    const atlas=createAtlasInertia(2.2);
    atlas.end();
    let settled=false;
    for(let i=0;i<240&&!settled;i+=1)settled=atlas.step(1/60,0).settled;
    expect(settled).toBe(true);
    expect(atlas.state.angle).toBeCloseTo(0,3);
  });

  it("keeps an equivalent multi-turn angle when snapping",()=>{
    const atlas=createAtlasInertia(Math.PI*2+.08);
    atlas.end();
    const frame=atlas.step(1/60,0);
    expect(frame.angle).toBeGreaterThan(6.2);
  });

  it("drops stale fling speed after the pointer is held still",()=>{
    const atlas=createAtlasInertia(0);
    atlas.begin(0,0);atlas.move(.5,16);atlas.end(1200);
    expect(atlas.state.velocity).toBe(0);
    const first=atlas.step(1/60,0);
    expect(first.delta).not.toBe(0);
    let settled=false;
    for(let i=0;i<240&&!settled;i+=1)settled=atlas.step(1/60,0).settled;
    expect(settled).toBe(true);
  });

  it("snaps immediately when reduced motion is requested",()=>{
    const atlas=createAtlasInertia(.4,true);
    atlas.begin(.4,0);atlas.move(.6,16);atlas.end();
    const frame=atlas.step(1/60,0);
    expect(frame.settled).toBe(true);
    expect(atlas.state.angle).toBeCloseTo(0,5);
  });
});
