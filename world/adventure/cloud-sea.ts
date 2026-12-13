import * as THREE from 'three';
import {VALLEY_SUN_DIRECTION_GLSL} from './prologue-sky';
import {crags} from './sky-gardens';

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
  // Most of the rock is under the lip, above the tapering keel. Fit a
  // soft occluder to that mass, sharing the actual island layout.
  const islands=crags.map(({x,y,z,width,depth,drop})=>
    new THREE.Vector4(x,y-.26*drop,z,Math.sqrt(width*depth)));
  const shape=`
    uniform sampler2D field;
    uniform float time;
    varying vec3 point;
    varying float clearance;
    varying float shade;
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
    uniforms:{field:{value:field},time:{value:0},air:{value:0},islands:{value:islands}},
    vertexShader:shape+`
      uniform vec4 islands[${islands.length}];
      void main(){
        vec2 p=position.xz;
        // Only broad folds move the surface. Small wisps change its lighting.
        float h=bank(drift(p));
        point=vec3(p.x,20.+34.*h+32.*smoothstep(280.,610.,length(p)),p.y);
        clearance=point.y-position.y;
        // Sun rays start at the moving cloud tops. Sample only on the
        // northern vertices and let the penumbra widen with separation.
        shade=0.;
        if(p.y<-40. && length(p)<360.){
          vec3 sun=${VALLEY_SUN_DIRECTION_GLSL};
          for(int i=0;i<${islands.length};i++){
            vec3 delta=islands[i].xyz-point;
            float along=dot(delta,sun), r=islands[i].w;
            float miss=length(delta-along*sun);
            float shadow=1.-smoothstep(.42*r,1.25*r+.13*max(0.,along),miss);
            float ambient=1.-smoothstep(.7*r,2.45*r,length(delta));
            shade=max(shade,max(.78*ambient,shadow*smoothstep(-r,r,along)));
          }
        }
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
        // Break the penumbra across the lit edges of the smaller folds.
        float crest=smoothstep(.18,.80,h+(h-lift)*1.62+.21*(detail-.5));
        float shadow=smoothstep(.03,.97,shade+.22*(.5-detail));
        float cover=smoothstep(110.,200.,radius+(h-.55)*78.+(detail-.5)*9.);
        cover*=smoothstep(0.,17.,clearance);
        float west=smoothstep(-.4,.85,dot(normalize(p),sun.xz));
        vec3 low=vec3(.06,.18,.32);
        vec3 light=mix(vec3(.87,.97,1.04),vec3(1.4,1.07,.73),west);
        vec3 color=mix(low,light,.16*h+.76*crest);
        color=mix(color,vec3(.028,.083,.145)+color*vec3(.095,.26,.42),shadow);

        float dusk=smoothstep(54.,68.,cameraPosition.y);
        // The rider can cross the inner rim. Measure air from the eye,
        // so distant folds lose contrast from either side of the lookout.
        vec3 ray=point-cameraPosition;
        vec3 view=normalize(ray);
        float haze=smoothstep(62.,395.,length(ray));
        float sunward=smoothstep(-.16,.75,dot(view.xz,normalize(sun.xz)));
        float rim=max(smoothstep(-.56,.88,view.z),.82*sunward);
        vec3 shadeColor=vec3(.26,.35,.59);
        vec3 edgeLight=mix(vec3(.62,.74,.98),vec3(1.36,.82,.49),rim);
        color*=mix(vec3(1.),mix(shadeColor,edgeLight,.14+.86*crest),dusk);
        vec3 horizon=mix(vec3(.36,.54,.82),vec3(1.14,.71,.51),rim);
        color=mix(color,horizon,haze*(.52+.12*dusk));
        gl_FragColor=vec4(color,cover*air*(1.-smoothstep(490.,622.,radius)));
      }`
  });
  material.addEventListener('dispose',()=>field.dispose());
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='CloudSea';
  mesh.renderOrder=-12;
  return mesh;
}
