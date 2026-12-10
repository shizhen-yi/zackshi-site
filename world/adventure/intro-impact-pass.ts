import {Vector2} from 'three';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {RELEASE_TIMING} from './intro-timeline';

/** Lens response after tone mapping, using the already-composited stars as the refraction source. */
export function createIntroImpactPass() {
  const pass=new ShaderPass({
    uniforms:{tDiffuse:{value:null},uAge:{value:0},uViewport:{value:new Vector2(1,1)},
      uCenter:{value:new Vector2(.5,.5)}},
    vertexShader:`
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform float uAge;
      uniform vec2 uViewport,uCenter;
      void main(){
        const float waveEnd=${RELEASE_TIMING.waveEnd.toFixed(2)};
        vec2 pixel=(vUv-uCenter)*uViewport;
        float diagonal=length(uViewport);
        float distancePx=length(pixel);
        vec2 radial=pixel/max(1.,distancePx);
        float t=clamp(uAge/waveEnd,0.,1.);
        float radius=(.012+.18*t+1.31*t*t*t)*diagonal;
        float band=(distancePx-radius)/(.06*min(uViewport.x,uViewport.y));
        float wave=(1.-smoothstep(.05,.49,t))*exp(-2.8*band*band);
        vec2 distorted=vUv+radial/uViewport*(wave*band*28.);
        float fringe=4.*exp(-uAge/.17)*(1.-smoothstep(.43,.60,uAge));
        vec2 offset=radial/uViewport*(fringe+wave*1.3);
        vec3 color=texture2D(tDiffuse,clamp(distorted,0.,1.)).rgb;
        color.r=texture2D(tDiffuse,clamp(distorted+offset,0.,1.)).r;
        color.b=texture2D(tDiffuse,clamp(distorted-offset,0.,1.)).b;
        float norm=distancePx/min(uViewport.x,uViewport.y);
        float age=uAge;
        float hot=8.5*exp(-age/.052)*exp(-pow(norm/(.040+age*.095),2.));
        float glow=.32*exp(-age/.14)*exp(-norm*norm/.024);
        float afterglow=.16*exp(-age/.35)*(1.-smoothstep(.78,1.04,age))*exp(-norm*norm/.048);
        color+=vec3(1.,.44,.09)*glow+vec3(1.,.25,.04)*afterglow;
        color=mix(color,vec3(1.,.93,.75),1.-exp(-hot));
        float edge=exp(-abs(distancePx-radius)/1.25)*(.50*exp(-age/.34))
          *(1.-smoothstep(.50,waveEnd,age));
        color+=edge*vec3(1.,.89,.68);
        float flash=.96*exp(-age/.041)*(1.-smoothstep(.16,.25,age));
        gl_FragColor=vec4(mix(color,vec3(1.,.98,.93),flash),1.);
      }
    `,
  });
  // The lens samples a tone-mapped image in both rehearsal and presentation.
  pass.material.toneMapped=false;
  pass.enabled=false;
  return pass;
}
