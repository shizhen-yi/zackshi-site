/** Each terrain click or keyboard scan keeps its emission point through the afterglow. */
export const SONAR_PULSE_LIFETIME = 2.5;
export const SONAR_MEMORY_AFTERGLOW = 1.65;
export const SONAR_VISUAL_LIFETIME = SONAR_PULSE_LIFETIME + SONAR_MEMORY_AFTERGLOW;
export const SONAR_COOLDOWN = .75;
export const SONAR_MAX_PULSES = Math.ceil(SONAR_VISUAL_LIFETIME / SONAR_COOLDOWN);

export type SonarPulse = {x:number;z:number;age:number};

export function sonarCrestOpacity(age:number) {
  if(!Number.isFinite(age)||age<0||age>=SONAR_PULSE_LIFETIME)return 0;
  return Math.max(0,1-age/SONAR_PULSE_LIFETIME)*.75;
}

export function createSonarPulses(): SonarPulse[] { return []; }

export function emitSonarPulse(pulses:SonarPulse[], x:number, z:number) {
  for(let i=pulses.length-1;i>=0;i--)if(pulses[i].age>=SONAR_VISUAL_LIFETIME)pulses.splice(i,1);
  // Six slots cover the crest and afterglow at the normal .75s cadence.
  if (pulses.length>=SONAR_MAX_PULSES) return false;
  pulses.push({x,z,age:0});
  return true;
}

export function advanceSonarPulses(pulses:SonarPulse[], deltaSeconds:number) {
  const delta=Number.isFinite(deltaSeconds)&&deltaSeconds>0?deltaSeconds:0;
  for(let i=pulses.length-1;i>=0;i--){
    pulses[i].age+=delta;
    if(pulses[i].age>=SONAR_VISUAL_LIFETIME)pulses.splice(i,1);
  }
}

export function resetSonarPulses(pulses:SonarPulse[]) { pulses.length=0; }
