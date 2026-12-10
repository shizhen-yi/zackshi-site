import {ARRIVAL_SPRING} from './terrain';
import {VALLEY_SUN_DIRECTION_GLSL} from './prologue-sky';

export function canopyWorldPosition(vertex:string) {
  return vertex.replace('#include <common>', '#include <common>\nvarying vec3 vDawnCanopy;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vDawnCanopy = (modelMatrix * vec4(transformed,1.)).xyz;
    `);
}

export const canopyArrivalLight = `
  if(uLandReveal<1.){
    float crown=smoothstep(1.4,13.5,vDawnCanopy.y);
    float east=smoothstep(-15.,20.,vDawnCanopy.x);
    float threshold=mix(.27,.014,crown)+east*.071;
    float illuminated=smoothstep(threshold,threshold+.40,uLandReveal);
    float daylight=max(uLandReveal,mix(uLandReveal,illuminated,.51+crown*.28));
    vec3 dawnFacing=inverseTransformDirection(normal,viewMatrix);
    float catches=smoothstep(-.14,.76,dot(dawnFacing,${VALLEY_SUN_DIRECTION_GLSL}));
    float flush=illuminated*(1.-smoothstep(.34,.96,uLandReveal));
    vec3 transmission=mix(vec3(.014,.073,.064),vec3(.097,.145,.056),catches);
    gl_FragColor.rgb=gl_FragColor.rgb*daylight+transmission*flush*(.12+.60*crown);
  }
`;

export const springArrivalLight = `
  gl_FragColor.rgb*=uLandReveal;
  if(uLandReveal>.12 && uLandReveal<.98){
    vec2 reflection=vSpringWorld.xz-vec2(${ARRIVAL_SPRING.x.toFixed(2)},${ARRIVAL_SPRING.z.toFixed(2)});
    float approach=smoothstep(.16,.71,uLandReveal);
    float bank=1.-smoothstep(2.6,3.8,length(reflection));
    float wet=smoothstep(.014,.081,vSpringDepth);
    float lead=dot(reflection,vec2(.67,-.48))-mix(-2.45,2.7,approach);
    float sheen=exp(-3.9*lead*lead);
    float wave=exp(-22.*abs(length(reflection*.92)-approach*3.9));
    float pulse=smoothstep(.12,.26,uLandReveal)*(1.-smoothstep(.69,.98,uLandReveal));
    gl_FragColor.rgb+=vec3(.13,.37,.36)*bank*wet*pulse*(.21+.41*sheen+.33*wave);
  }
`;

export const skyRockArrivalLight = `
  gl_FragColor.rgb*=uLandReveal;
  if(uLandReveal>0. && uLandReveal<1.){
    vec3 rockNormal=normalize(vSkyNormal);
    float exposed=smoothstep(-.57,.67,dot(rockNormal,${VALLEY_SUN_DIRECTION_GLSL}));
    float ledge=gardenLedge(vSkyLedge);
    float lip=ledge*(.28+.72*smoothstep(-.28,.45,rockNormal.y));
    float age=gardenRockAge(vDawnStart,vSkyLedge,uLandTravel);
    float rim=gardenRim(age)*lip;
    float crest=gardenDawnCrest(age);
    float wake=gardenDawnWake(age);
    float lit=smoothstep(-.018,.067,age);
    float dawn=1.-smoothstep(.840,.932,uLandTravel);
    vec3 shade=mix(vec3(.20,.22,.29),vec3(.95,.94,.81),lit);
    float relief=clamp(.43+dot(gl_FragColor.rgb,vec3(.24,.67,.09))*2.9,.43,1.);
    gl_FragColor.rgb*=mix(vec3(1.),shade,dawn);
    // The bright lip passes first. A warmer reflection rolls down the exposed seams.
    float striation=.27+.73*layer;
    vec3 edge=gardenAmber*(1.10*rim+crest*(.26+3.05*lip));
    vec3 face=gardenCopper*(.55*crest+.36*wake)*(1.-lip);
    gl_FragColor.rgb+=(edge+face)*relief*striation*dawn*(.49+.51*exposed);
  }
`;

export const skyWaterArrivalLight = `
  gl_FragColor.rgb*=uLandReveal;
  if(uLandReveal>0. && uLandReveal<1.){
    float age=gardenFallAge(vDawnStart,vSkyFall.y,uLandTravel);
    float flowLight=gardenDawnCrest(age);
    float wake=gardenDawnWake(age);
    float wet=smoothstep(-.005,.047,age);
    float dawn=1.-smoothstep(.883,.955,uLandTravel);
    float spill=smoothstep(.76,.97,vSkyFall.y);
    vec3 headColor=mix(gardenMint,gardenAmber,spill*.74);
    gl_FragColor.rgb*=mix(1.,.10+.70*wet,dawn);
    gl_FragColor.rgb+=(headColor*3.8*flowLight+gardenMint*.82*wake)*(.14+.86*whitewater)*dawn;
    gl_FragColor.a*=mix(1.,.11+.76*wet+.35*flowLight,dawn);
  }
`;
