import {describe,expect,it} from 'vitest';
import {advanceSonarPulses,createSonarPulses,emitSonarPulse,SONAR_MAX_PULSES,SONAR_PULSE_LIFETIME,SONAR_VISUAL_LIFETIME,sonarCrestOpacity} from '../../world/adventure/sonar-pulses';

describe('visible sonar rings',()=>{
  it('keeps each emission at its own origin until its natural visual expiry',()=>{
    const pulses=createSonarPulses();
    expect(emitSonarPulse(pulses,4,8)).toBe(true);
    advanceSonarPulses(pulses,.75);
    expect(emitSonarPulse(pulses,-12,3)).toBe(true);
    expect(pulses).toEqual([{x:4,z:8,age:.75},{x:-12,z:3,age:0}]);
    advanceSonarPulses(pulses,SONAR_PULSE_LIFETIME-.75-.01);
    expect(pulses.map(p=>[p.x,p.z])).toEqual([[4,8],[-12,3]]);
    advanceSonarPulses(pulses,.02);
    expect(pulses.map(p=>[p.x,p.z])).toEqual([[4,8],[-12,3]]);
    expect(sonarCrestOpacity(SONAR_PULSE_LIFETIME)).toBe(0);
    // After the first crest disappears, its last illuminated contours still
    // have time to fade. The second emission runs on its own clock.
    advanceSonarPulses(pulses,SONAR_VISUAL_LIFETIME - pulses[0].age + .01);
    expect(pulses.map(p=>p.x)).toEqual([-12]);
    advanceSonarPulses(pulses,.75);
    expect(pulses).toEqual([]);
  });

  it('has enough slots for the complete 0.75s cadence without evicting a live ring',()=>{
    const pulses=createSonarPulses();
    for(let i=0;i<SONAR_MAX_PULSES;i++){expect(emitSonarPulse(pulses,i,i*2)).toBe(true);if(i<SONAR_MAX_PULSES-1)advanceSonarPulses(pulses,.75);}
    expect(pulses).toHaveLength(SONAR_MAX_PULSES);
    expect(emitSonarPulse(pulses,99,99)).toBe(false);
    expect(pulses[0]).toMatchObject({x:0,z:0});
  });
});
