import * as THREE from 'three';
import {PLACES} from './terrain';

/** Radius in world metres and strength of the light passing over the valley. */
export type ReturnWave = THREE.IUniform<THREE.Vector2>;

const origin = PLACES[3];
const duration = 5.4;
const waveSpeed = 19;

function signalGeometry() {
  const positions: number[]=[], uv: number[]=[], streams: number[]=[], indices: number[]=[];
  const rows=48,cols=8,stride=cols+1;
  for(let band=0;band<5;band++){
    const first=positions.length/3;
    for(let row=0;row<=rows;row++){
      const t=row/rows;
      const spiral=band>1;
      const turn=spiral?(band-2)*Math.PI*2/3+t*9.0:band*Math.PI/2;
      const radius=spiral?(.16+1.24*Math.sin(t*Math.PI*.94))*t**.28:0;
      const width=spiral?(.15+.20*Math.sin(Math.PI*t))*(1-.40*t):.125*(1-.56*t);
      for(let col=0;col<=cols;col++){
        const u=col/cols,w=(2*u-1)*width;
        positions.push(Math.cos(turn)*radius-Math.sin(turn)*w,5.9+26*t,Math.sin(turn)*radius+Math.cos(turn)*w);
        uv.push(u,t);
        streams.push(spiral?1:0);
        if(row&&col){
          const a=first+(row-1)*stride+col-1,b=a+stride;
          indices.push(a,a+1,b,a+1,b+1,b);
        }
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('stream',new THREE.Float32BufferAttribute(streams,1));
  geometry.setIndex(indices);
  return geometry;
}

export function createReturnBroadcast() {
  const wave:ReturnWave={value:new THREE.Vector2()};
  const transmission={value:new THREE.Vector2()};
  const material=new THREE.ShaderMaterial({
    uniforms:{uTransmission:transmission},
    vertexShader:`
      attribute float stream;
      varying vec2 vRibbon;
      varying float vStream;
      void main(){
        vRibbon=uv;
        vStream=stream;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec2 vRibbon;
      varying float vStream;
      uniform vec2 uTransmission;
      void main(){
        float t=vRibbon.y;
        float leading=clamp(uTransmission.x*1.55,0.,1.25);
        float lift=1.-smoothstep(leading-.16,leading,t);
        float taper=1.-smoothstep(.67,1.,t);
        float edge=1.-smoothstep(.12,.5,abs(vRibbon.x-.5));
        float folds=.65+.35*sin(t*43.-uTransmission.x*9.+vRibbon.x*8.);
        float gold=1.-smoothstep(.04,.68,t);
        vec3 spectrum=mix(vec3(.39,1.05,1.18),vec3(1.87,1.28,.55),gold);
        float shape=mix(edge*.81,edge*folds*.55*sqrt(t),vStream);
        gl_FragColor=vec4(spectrum,shape*lift*taper*uTransmission.y);
      }
    `,
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    toneMapped:false,
  });
  const ribbon=new THREE.Mesh(signalGeometry(),material);
  ribbon.name='ReturnSignalRibbon';
  ribbon.visible=false;

  let age: number|undefined;
  function clear(){
    age=undefined;
    ribbon.visible=false;
    wave.value.set(0,0);
    transmission.value.set(0,0);
  }

  return {
    ribbon,wave,
    send(){age=0;},
    clear,
    update(dt:number){
      if(age===undefined)return;
      age+=Math.max(0,Math.min(dt,.1));
      if(age>=duration){clear();return;}
      const beam=THREE.MathUtils.smoothstep(age,0,.26)*(1-THREE.MathUtils.smoothstep(age,1.38,2.92));
      transmission.value.set(age,beam);
      ribbon.visible=beam>0;
      const radius=Math.max(0,age-.15)*waveSpeed;
      const strength=THREE.MathUtils.smoothstep(age,.15,.62)*(1-THREE.MathUtils.smoothstep(age,3.92,duration));
      wave.value.set(radius,strength);
    },
  };
}

/** Put the same light on plant surfaces and on the brass along the trail. */
export function catchReturnWave(material: THREE.Material,wave:ReturnWave,intensity:number) {
  const hook=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    hook.call(material,shader,renderer);
    shader.uniforms.uReturnWave=wave;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vReturnGround;')
      .replace('#include <project_vertex>',`
        vec4 returnLocal=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          returnLocal=instanceMatrix*returnLocal;
        #endif
        vReturnGround=(modelMatrix*returnLocal).xz;
        #include <project_vertex>
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform vec2 uReturnWave; varying vec2 vReturnGround;')
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        if(uReturnWave.y>0.){
          float lag=uReturnWave.x-distance(vReturnGround,vec2(${origin.x.toFixed(1)},${origin.z.toFixed(1)}));
          float crest=smoothstep(-2.5,0.,lag)*(1.-smoothstep(.3,5.2,lag));
          float wake=smoothstep(-.6,2.,lag)*(1.-smoothstep(6.,14.,lag));
          vec3 splash=vec3(.46,1.02,.86)*crest + vec3(.11,.49,.57)*wake*.52;
          totalEmissiveRadiance += splash*uReturnWave.y*${intensity.toFixed(2)};
        }
      `);
  };
  material.customProgramCacheKey=()=>`${key}-return-wave-${intensity}`;
}
