import {MathUtils, type Vector4} from 'three';
import {SONAR_SPEED} from './sonar-discovery';
import {SONAR_MAX_PULSES} from './sonar-pulses';

const reach = 31.5;
const rise = .13;
const crestEnd = .27;
const decay = .72;

export function createLivingSignal(pulses: readonly Vector4[]) {
  const active={value:0};
  return {
    pulses,
    active,
    uniforms:{uLivingSignalActive:active,uLivingSignalPulses:{value:pulses}},
    update() { active.value=pulses.some(pulse=>pulse.z>=0)?1:0; },
  };
}

export type LivingSignal = ReturnType<typeof createLivingSignal>;

/** The observable wave reaches a fish when it reaches that same spot in the pool. */
export function livingCrest(distance:number, age:number, delay:number) {
  if (age<0 || distance>=reach) return 0;
  const since=age-distance/SONAR_SPEED-delay;
  const attenuation=1-MathUtils.smoothstep(distance,6,reach);
  return MathUtils.smoothstep(since,0,rise)*(1-MathUtils.smoothstep(since,crestEnd,decay))*attenuation;
}

// Sample at the roots rather than per fragment. All the veins of a frond
// share one wave arrival, with a short delay as the glow climbs up its blade.
export const LIVING_SIGNAL_VERTEX = `
  uniform float uLivingSignalActive;
  uniform vec4 uLivingSignalPulses[${SONAR_MAX_PULSES}];
  vec2 livingSignalAt(vec2 position,float delay){
    vec2 response=vec2(0.);
    if(uLivingSignalActive<.5) return response;
    for(int i=0;i<${SONAR_MAX_PULSES};i++){
      vec4 pulse=uLivingSignalPulses[i];
      if(pulse.z<0.) continue;
      vec2 offset=position-pulse.xy;
      float squared=dot(offset,offset);
      if(squared>=${(reach*reach).toFixed(3)})continue;
      float radius=sqrt(squared);
      float since=pulse.z-radius/${SONAR_SPEED.toFixed(1)}-delay;
      float attenuation=1.-smoothstep(6.,${reach.toFixed(1)},radius);
      float crest=smoothstep(0.,${rise},since)*(1.-smoothstep(${crestEnd},${decay},since));
      float memory=smoothstep(.19,.50,since)*(1.-smoothstep(.58,1.38,since));
      response=max(response,vec2(crest,memory)*attenuation);
    }
    return response;
  }
`;
