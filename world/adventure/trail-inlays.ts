import * as THREE from 'three';
import {SONAR_MEMORY_AFTERGLOW,SONAR_MAX_PULSES,SONAR_PULSE_LIFETIME} from './sonar-pulses';
import {SONAR_SPEED} from './sonar-discovery';
import {TRAIL_GUIDE_DISTANCE_ATTRIBUTE,TRAIL_REPLY_DISTANCE_ATTRIBUTE} from './trail-guidance';
import type {TrailMountPose} from './stone-trails';

/** Shared engine pulse layout: x/z origin, age in seconds, crest opacity. */
export type TrailPulseData = readonly THREE.Vector4[];
/** Mutable per-instance selector; callers update this attribute for route emphasis. */
export const TRAIL_SELECTED_ATTRIBUTE='aSelectedTrail';

function makeInsetGeometry() {
  // A split wing set in jade. The stamp reads from either end of the path.
  // Mirror a quarter of the metalwork, reversing winding on the odd mirrors.
  const positions:number[]=[], kinds:number[]=[];
  type Point = [number,number];
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const facet=(kind:number,a:Point,b:Point,c:Point)=>{
      for(const [x,z] of sx===sz?[a,b,c]:[a,c,b]){
        positions.push(sx*x,.003+kind*.004,sz*z);
        kinds.push(kind);
      }
    };
    facet(0,[0,0],[0,.245],[.128,0]);
    facet(1,[0,0],[0,.185],[.078,0]);
    facet(0,[.08,.143],[.24,.108],[.143,0]);
    facet(1,[.112,.112],[.217,.101],[.15,.036]);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('aFaceKind',new THREE.Float32BufferAttribute(kinds,1));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Add one batched, physically mounted survey-inlay mesh. `pulseData` is the
 * engine's live Vector4 array; the shader reads it directly, so callers only
 * update their existing pulse vectors and never allocate or copy per frame.
 */
export function createTrailInlays(parent:THREE.Group,anchors:readonly TrailMountPose[],pulseData:TrailPulseData,
  wayfinderPosition?:THREE.Vector3,reply?:THREE.IUniform<THREE.Vector2>):THREE.InstancedMesh {
  const geometry=makeInsetGeometry();
  const material=new THREE.MeshStandardMaterial({color:'#242522',roughness:.76,metalness:.42,emissive:'#1b1209',emissiveIntensity:.08});
  material.onBeforeCompile=shader=>{
    shader.uniforms.uTrailSonar={value:pulseData};
    shader.uniforms.uWayfinderPosition={value:new THREE.Vector2(wayfinderPosition?.x ?? 0,wayfinderPosition?.z ?? 0)};
    shader.uniforms.uGuideEnabled={value:wayfinderPosition ? 1 : 0};
    shader.uniforms.uTrailReply=reply??{value:new THREE.Vector2(-1,0)};
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute float aFaceKind; attribute float aSelectedTrail; attribute float aTrailGuideDistance; attribute float aTrailReplyDistance; varying float vFaceKind; varying float vSelectedTrail; varying float vTrailGuideDistance; varying float vTrailReplyDistance; varying vec3 vTrailInlayWorld;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvFaceKind=aFaceKind;vSelectedTrail=aSelectedTrail;vTrailGuideDistance=aTrailGuideDistance;vTrailReplyDistance=aTrailReplyDistance;vTrailInlayWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
varying float vFaceKind; varying float vSelectedTrail; varying float vTrailGuideDistance; varying vec3 vTrailInlayWorld;
varying float vTrailReplyDistance;
uniform vec4 uTrailSonar[${SONAR_MAX_PULSES}]; uniform vec2 uWayfinderPosition; uniform float uGuideEnabled; uniform vec2 uTrailReply;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 bedColor=vec3(.014,.031,.027);
        vec3 brassColor=mix(vec3(.055,.115,.092),vec3(.64,.285,.038),vSelectedTrail);
        diffuseColor.rgb=mix(bedColor,brassColor,step(.5,vFaceKind));`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        float trailFlash=0.;
        for(int i=0;i<${SONAR_MAX_PULSES};i++){
          vec4 pulse=uTrailSonar[i];
          if(pulse.z>=0.){
            float distanceMetres=distance(vTrailInlayWorld.xz,pulse.xy);
            float arrival=distanceMetres/${SONAR_SPEED.toFixed(1)};
            float sinceCrest=pulse.z-arrival;
            float memory=${SONAR_MEMORY_AFTERGLOW.toFixed(2)}+vSelectedTrail*.85;
            if(arrival<${SONAR_PULSE_LIFETIME.toFixed(1)}&&sinceCrest>=0.&&sinceCrest<memory){
              float fade=1.-smoothstep(0.,memory,sinceCrest);
              float strength=.75*(1.-arrival/${SONAR_PULSE_LIFETIME.toFixed(1)});
              trailFlash=max(trailFlash,fade*strength*(1.+vSelectedTrail*.35));
            }
          }
        }
        float guideFlash=0.;
        if (vTrailGuideDistance>=0. && uGuideEnabled>.5 && uTrailReply.y<=0.) {
          for (int i=0;i<${SONAR_MAX_PULSES};i++) {
            vec4 pulse=uTrailSonar[i];
            if (pulse.z>=0.) {
              float impact=distance(pulse.xy,uWayfinderPosition)/${SONAR_SPEED.toFixed(1)};
              if(impact>=${SONAR_PULSE_LIFETIME.toFixed(1)})continue;
              float reached=pulse.z-impact;
              float head=reached*${SONAR_SPEED.toFixed(1)};
              float delta=abs(vTrailGuideDistance-head);
              guideFlash=max(guideFlash, (1.-smoothstep(0.,2.2,delta))*smoothstep(0.,.12,reached)*(.78-smoothstep(6.,20.,vTrailGuideDistance)*.18));
            }
          }
        }
        // A lasting amber glint identifies the selected fork between pulses.
        totalEmissiveRadiance+=vec3(1.12,.41,.038)*vSelectedTrail*step(.5,vFaceKind);
        totalEmissiveRadiance+=vec3(.95,.58,.20)*trailFlash*step(.5,vFaceKind)*.85;
        totalEmissiveRadiance+=vec3(.78,.91,1.)*guideFlash*step(.5,vFaceKind)*.72;
        if (uTrailReply.y>0. && vTrailReplyDistance>=0.) {
          float lag=uTrailReply.x-vTrailReplyDistance;
          float head=smoothstep(-1.7,0.,lag)*(1.-smoothstep(.25,2.2,lag));
          float wake=smoothstep(-.2,.24,lag)*(1.-smoothstep(2.,5.1,lag));
          vec3 light=vec3(.53,.84,1.17)*head*1.90+vec3(.34,.49,.58)*wake*.68;
          totalEmissiveRadiance+=light*uTrailReply.y*mix(.18,1.,step(.5,vFaceKind));
        }`);
  };
  material.customProgramCacheKey=()=> 'trail-inlay-mounted-sonar-v5';
  const mesh=new THREE.InstancedMesh(geometry,material,anchors.length);
  geometry.setAttribute(TRAIL_SELECTED_ATTRIBUTE,new THREE.InstancedBufferAttribute(new Float32Array(anchors.length),1));
  geometry.setAttribute(TRAIL_GUIDE_DISTANCE_ATTRIBUTE,new THREE.InstancedBufferAttribute(new Float32Array(anchors.length).fill(-1),1));
  geometry.setAttribute(TRAIL_REPLY_DISTANCE_ATTRIBUTE,new THREE.InstancedBufferAttribute(new Float32Array(anchors.length).fill(-1),1));
  mesh.name='TrailSurveyInlays';mesh.castShadow=false;mesh.receiveShadow=false;
  mesh.userData.trailAnchorCenters=anchors.map(anchor=>anchor.position.clone());
  mesh.userData.trailSelectedAttribute=TRAIL_SELECTED_ATTRIBUTE;
  mesh.userData.trailGuideDistanceAttribute=TRAIL_GUIDE_DISTANCE_ATTRIBUTE;
  const dummy=new THREE.Object3D();
  for(let i=0;i<anchors.length;i++){
    const anchor=anchors[i];dummy.position.copy(anchor.position);dummy.quaternion.copy(anchor.quaternion);dummy.scale.setScalar(1);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate=true;parent.add(mesh);return mesh;
}
