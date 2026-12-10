import * as THREE from 'three';
import {VALLEY_SUN_POSITION} from './prologue-sky';

// Shafts are placed in gaps in the canopy, using the same bearing as the
// world's real directional light. They are soft, depth-tested volumes of air.
const clearings = [
  {x:3.0,z:13.5,height:10.4,width:2.10,strength:.13},
  {x:6.9,z:13.7,height:13.8,width:1.75,strength:.19},
  {x:9.1,z:11.6,height:11.0,width:1.19,strength:.12},
  {x:-9.2,z:-1.3,height:14.6,width:2.21,strength:.14},
  {x:-12.0,z:-25.0,height:12.1,width:2.85,strength:.11},
  {x:16.0,z:-18.8,height:11.5,width:2.41,strength:.09},
] as const;
const beamDirection = new THREE.Vector3(...VALLEY_SUN_POSITION).normalize();

// The arrival banks receive cool reflected skylight and a warmer patch
// beneath the first canopy opening. Evaluate both at the vertices.
const arrivalClearing = clearings[0];
export const forestBounceVertex = `
  varying vec2 vForestBounce;
  vec2 forestBounceAt(vec3 world) {
    vec2 bank = (world.xz - vec2(-1.2,19.8)) * vec2(.073,.089);
    vec2 gap = (world.xz - vec2(${arrivalClearing.x.toFixed(1)},${arrivalClearing.z.toFixed(1)})) * vec2(.22,.15);
    float cool = 1. - smoothstep(.1,1.,dot(bank,bank));
    float warm = 1. - smoothstep(.06,1.,dot(gap,gap));
    return vec2(cool,warm) * (1. - smoothstep(3.5,13.,world.y));
  }
`;

export const forestBounceFragment = `
  varying vec2 vForestBounce;
  vec3 forestBounce() {
    return vForestBounce.x * vec3(.29,.52,.55)
      + vForestBounce.y * vec3(1.14,.66,.24);
  }
`;

export function buildForestLight(height: (x:number,z:number)=>number, clock: {value:number}) {
  const geometry = new THREE.PlaneGeometry(2,2);
  const strength = new Float32Array(clearings.map(c=>c.strength));
  geometry.setAttribute('shaftStrength',new THREE.InstancedBufferAttribute(strength,1));
  const material = new THREE.ShaderMaterial({
    uniforms:{uTime:clock,uBearing:{value:beamDirection}},
    vertexShader:`
      uniform vec3 uBearing;
      attribute float shaftStrength;
      varying vec2 vBeam;
      varying float vStrength;
      varying vec3 vBeamWorld;
      void main(){
        vec3 origin=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
        float lengthScale=length(instanceMatrix[0].xyz);
        float width=length(instanceMatrix[1].xyz);
        vec3 nearSun=origin+uBearing*(uv.y*lengthScale);
        vec3 eye=cameraPosition-nearSun;
        vec3 across=normalize(cross(uBearing,eye)+vec3(.001,.0,.0));
        vec3 point=nearSun+across*(position.x*width*mix(1.25,.47,uv.y));
        vBeam=vec2(position.x,uv.y);
        vStrength=shaftStrength;
        vBeamWorld=point;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }
    `,
    fragmentShader:`
      uniform float uTime;
      uniform vec3 uBearing;
      varying vec2 vBeam;
      varying float vStrength;
      varying vec3 vBeamWorld;
      void main(){
        vec3 view=cameraPosition-vBeamWorld;
        float forward=1.-smoothstep(.05,.98,dot(uBearing,normalize(view)));
        float nearFade=smoothstep(1.,6.,length(view));
        float edge=1.-smoothstep(.08,1.,abs(vBeam.x));
        float ends=smoothstep(.015,.30,vBeam.y)*(1.-smoothstep(.54,1.,vBeam.y));
        float strands=.81+.13*cos(12.*vBeam.x+sin(vBeam.y*4.+uTime*.39))+.06*cos(29.*vBeam.x+uTime*.21);
        float density=edge*edge*ends*nearFade*strands*vStrength*(.46+.54*forward);
        gl_FragColor=vec4(vec3(1.,.86,.57),density);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
  });
  const light = new THREE.InstancedMesh(geometry,material,clearings.length);
  light.name = 'CanopySunshafts';
  // The real proxy vertices are placed by the vertex shader, beyond the
  // bounds of the compact instance matrices.
  light.frustumCulled = false;
  light.renderOrder = 4;
  const pose = new THREE.Object3D();
  for(const [i,clearing] of clearings.entries()){
    const {x,z}=clearing;
    pose.position.set(x,height(x,z)-.4,z);
    pose.scale.set(clearing.height/beamDirection.y,clearing.width,1);
    pose.updateMatrix();
    light.setMatrixAt(i,pose.matrix);
  }
  return light;
}
