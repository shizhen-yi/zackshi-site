import {describe,expect,it} from 'vitest';
import {nextObjective,objectiveBearing} from '../../world/adventure/navigation';

describe('expedition objective',()=>{
  it('excludes discovered projects even when they are closer',()=>{
    expect(nextObjective({x:24,z:15},[]).id).toBe('virtualpad');
    expect(nextObjective({x:24,z:15},['virtualpad']).id).toBe('zhiji');
  });
  it('never sends an incomplete expedition to the return beacon',()=>{
    expect(nextObjective({x:-4,z:-38},['zhiji','virtualpad']).id).toBe('painbomber');
  });
  it('returns to the beacon after all three projects, ignoring unrelated IDs',()=>{
    expect(nextObjective({x:0,z:20},['painbomber','zhiji','virtualpad','old-id']).id).toBe('beacon');
  });
  it('points right to an eastern objective and forward after turning right',()=>{
    expect(objectiveBearing({x:0,z:0},{x:5,z:0},0)).toBeCloseTo(Math.PI/2);
    expect(objectiveBearing({x:0,z:0},{x:5,z:0},-Math.PI/2)).toBeCloseTo(0);
    expect(objectiveBearing({x:0,z:0},{x:0,z:-5},0)).toBe(0);
  });
});
