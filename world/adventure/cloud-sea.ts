import * as THREE from 'three';
import {VALLEY_SUN_DIRECTION_GLSL} from './prologue-sky';

/** A broken cloud layer below the outer islands. Keep the basin and the
 * mountains above the cloud tops clear for navigation. */
export function createCloudSea(mountainHeight?:(x:number,z:number)=>number){
  // Keep samples dense by the peaks. Bake the local rock height once so
  // drifting clouds thin out against a slope instead of cutting through it.
  const geometry=new THREE.RingGeometry(90,630,224,72).rotateX(-Math.PI/2);
  const vertices=geometry.getAttribute('position');
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),z=vertices.getZ(i),r=Math.hypot(x,z);
    const t=(r-90)/540;
    const scale=(90+190*t+350*t**3)/r;
    const floor=r*scale<265?mountainHeight?.(x*scale,z*scale):0;
    vertices.setXYZ(i,x*scale,floor??0,z*scale);
  }
  const size=128, data=new Uint8Array(size*size);
  let seed=89;
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    data[i]=seed>>>24;
  }
  const field=new THREE.DataTexture(data,size,size,THREE.RedFormat);
  field.wrapS=field.wrapT=THREE.RepeatWrapping;
  field.magFilter=THREE.LinearFilter;
  field.minFilter=THREE.LinearMipmapLinearFilter;
  field.generateMipmaps=true;
  field.needsUpdate=true;
  const shape=`
    uniform sampler2D field;
    uniform float time;
    varying vec3 point;
    varying float clearance;
    float wind(vec2 p){
      vec2 f=fract(p);
      return texture2D(field,(floor(p)+f*f*(3.-2.*f)+.5)/${size.toFixed(1)}).r;
    }
    vec2 drift(vec2 p){return (p-vec2(.42,.13)*time)*vec2(.027,.04);}
    float bank(vec2 u){return wind(u)*.50+wind(u*2.07+7.4)*.29;}
    float cloud(vec2 p){
      vec2 u=drift(p);
      return bank(u)+wind(u*4.13)*.14+wind(u*8.31)*.07;
    }
  `;
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{field:{value:field},time:{value:0},air:{value:0}},
    vertexShader:shape+`
      void main(){
        vec2 p=position.xz;
        // Only broad folds move the surface. Small wisps change its lighting.
        float h=bank(drift(p));
        point=vec3(p.x,20.+34.*h+32.*smoothstep(280.,610.,length(p)),p.y);
        clearance=point.y-position.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`,
    fragmentShader:shape+`
      uniform float air;
      void main(){
        float radius=length(point.xz);
        vec2 p=point.xz;
        vec3 sun=${VALLEY_SUN_DIRECTION_GLSL};
        float h=cloud(p);
        float lift=cloud(p+sun.xz*6.);
        vec2 wisps=(p-vec2(.6,.16)*time)*vec2(.37,.68);
        float detail=wind(wisps)*.66+wind(wisps*2.13)*.34;
        float crest=smoothstep(.17,.79,h+(h-lift)*1.35+.15*(detail-.5));
        float cover=smoothstep(110.,200.,radius+(h-.55)*78.+(detail-.5)*9.);
        cover*=smoothstep(0.,17.,clearance);
        float west=smoothstep(-.4,.85,dot(normalize(p),sun.xz));
        vec3 low=vec3(.10,.25,.39);
        vec3 light=mix(vec3(.87,.97,1.04),vec3(1.4,1.07,.73),west);
        vec3 color=mix(low,light,.16*h+.76*crest);
        color=mix(color,vec3(.3,.63,.86),smoothstep(205.,560.,radius)*.85);
        gl_FragColor=vec4(color,cover*air*(1.-smoothstep(490.,622.,radius)));
      }`
  });
  material.addEventListener('dispose',()=>field.dispose());
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='CloudSea';
  mesh.renderOrder=-12;
  return mesh;
}
