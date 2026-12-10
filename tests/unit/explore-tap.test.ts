import {describe,expect,it} from 'vitest';
import {beginExplorePointer,endExplorePointer,moveExplorePointer} from '../../world/adventure/explore-tap';

describe('desktop exploration pointer gestures',()=>{
  it('recognises a short click within the movement tolerance',()=>{
    const gesture=beginExplorePointer(120,80,1000);
    expect(endExplorePointer(gesture,121,80,1180)).toBe(true);
  });

  it('rejects a drag after an out-and-back movement',()=>{
    const gesture=beginExplorePointer(0,0,0);
    moveExplorePointer(gesture,14,0);
    moveExplorePointer(gesture,1,0);
    expect(endExplorePointer(gesture,0,0,120)).toBe(false);
  });

  it('rejects a slow cumulative drag even when each move is small',()=>{
    const gesture=beginExplorePointer(0,0,0);
    for(let x=1;x<=9;x+=1) moveExplorePointer(gesture,x,0);
    expect(endExplorePointer(gesture,9,0,120)).toBe(false);
  });

  it('rejects a long press even when the pointer stays still',()=>{
    const gesture=beginExplorePointer(5,7,20);
    expect(endExplorePointer(gesture,5,7,671)).toBe(false);
  });

  it('accepts the exact distance and duration limits',()=>{
    const gesture=beginExplorePointer(0,0,10);
    moveExplorePointer(gesture,8,0);
    expect(endExplorePointer(gesture,0,0,660)).toBe(true);
  });

  it('uses the release position even without an intervening pointermove',()=>{
    const gesture=beginExplorePointer(0,0,0);
    expect(endExplorePointer(gesture,7,7,100)).toBe(false);
  });
});
