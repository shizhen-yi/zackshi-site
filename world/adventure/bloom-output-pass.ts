import * as THREE from 'three';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {OutputShader} from 'three/addons/shaders/OutputShader.js';
import {withRidgeLayer, type RidgeLayer} from './ridge-handoff-pass';

const COMBINED_FRAGMENT=OutputShader.fragmentShader
 .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n\n\t\tuniform sampler2D tBloom;\n\t\tuniform float bloomEnabled;')
 .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\n\t\t\tif ( bloomEnabled > 0.5 ) gl_FragColor += texture2D( tBloom, vUv );');

const TEMPORAL_FUNCTION = `
 uniform sampler2D previousColor;
 uniform sampler2D previousDepth;
 uniform sampler2D currentDepth;
 uniform mat4 clipToPrevious;
 uniform bool useTemporal;
 uniform bool steadyCoverage;

 vec3 reusePreviousSample(vec3 current, vec2 uv) {
  // At rest each frame stores one of the two subpixel coverage positions.
  // Average the pair at the original pixel before any motion approximation.
  if(steadyCoverage)return mix(current,texture2D(previousColor,uv).rgb,.5);
  float depth=texture2D(currentDepth,uv).r;
  if(depth>0.99995)return current;
  vec4 reprojected=clipToPrevious*vec4(uv*2.-1.,depth*2.-1.,1.);
  if(reprojected.w<=0.)return current;
  vec3 projected=reprojected.xyz/reprojected.w*.5+.5;
  if(any(lessThan(projected,vec3(0.)))||any(greaterThan(projected,vec3(1.))))return current;
  float difference=abs(texture2D(previousDepth,projected.xy).r-projected.z);
  float threshold=max(.00009,(1.-projected.z)*.022);
  if(difference>threshold)return current;
  vec3 previous=texture2D(previousColor,projected.xy).rgb;
  vec3 separation=abs(previous-current);
  float disagreement=max(separation.r,max(separation.g,separation.b));
  float agreement=1.-smoothstep(.045,.24,disagreement);
  return mix(current,previous,.5*agreement);
 }
`;

const SCENE_RECONSTRUCTION = `
 uniform bool reconstructScene;
 uniform bool edgeAwareScene;
 uniform vec2 sceneTexels;

 vec4 cubicWeights(float t){
  float square=t*t;
  return vec4(t*(-.5+t*(1.-.5*t)),1.+square*(-2.5+1.5*t),
    t*(.5+t*(2.-1.5*t)),square*(-.5+.5*t));
 }

 vec4 sampleReconstructedScene(vec2 uv){
  vec2 point=uv*sceneTexels-.5;
  vec2 origin=floor(point);
  vec2 offset=point-origin;
  vec4 x=cubicWeights(offset.x), y=cubicWeights(offset.y);
  vec2 weights=vec2(x.y+x.z,y.y+y.z);
  vec2 center=origin+.5+vec2(x.z,y.z)/weights;
  vec2 topLeft=origin-.5;
  vec2 bottomRight=origin+2.5;
  vec4 w=vec4(x.x*weights.y,x.w*weights.y,y.x*weights.x,y.w*weights.x);
  float middle=weights.x*weights.y;
  vec4 central=texture2D(tDiffuse,center/sceneTexels);
  vec4 left=texture2D(tDiffuse,vec2(topLeft.x,center.y)/sceneTexels);
  vec4 right=texture2D(tDiffuse,vec2(bottomRight.x,center.y)/sceneTexels);
  vec4 top=texture2D(tDiffuse,vec2(center.x,topLeft.y)/sceneTexels);
  vec4 bottom=texture2D(tDiffuse,vec2(center.x,bottomRight.y)/sceneTexels);
  vec4 result=central*middle;
  result+=left*w.x;
  result+=right*w.y;
  result+=top*w.z;
  result+=bottom*w.w;
  result/=middle+dot(w,vec4(1.));
  if(edgeAwareScene){
   const vec3 luminance=vec3(.2126,.7152,.0722);
   vec4 neighborLuma=vec4(dot(left.rgb,luminance),dot(right.rgb,luminance),
     dot(top.rgb,luminance),dot(bottom.rgb,luminance));
   float centralLuma=dot(central.rgb,luminance);
   float darkest=min(centralLuma,min(min(neighborLuma.x,neighborLuma.y),min(neighborLuma.z,neighborLuma.w)));
   float brightest=max(centralLuma,max(max(neighborLuma.x,neighborLuma.y),max(neighborLuma.z,neighborLuma.w)));
   float span=brightest-darkest;
   float gradient=max(abs(neighborLuma.x-neighborLuma.y),abs(neighborLuma.z-neighborLuma.w));
   // Boost coherent edges while leaving isolated highlights and flat areas alone.
   float strength=.70*smoothstep(.06,.28,span/max(.12,brightest))
     * smoothstep(.24,.82,gradient/max(.0001,span));
   vec3 lower=min(result.rgb,min(min(left.rgb,right.rgb),min(top.rgb,bottom.rgb)));
   vec3 upper=max(result.rgb,max(max(left.rgb,right.rgb),max(top.rgb,bottom.rgb)));
   result.rgb=clamp(result.rgb+(result.rgb-central.rgb)*strength,lower,upper);
  }
  return max(vec4(0.),result);
 }
`;

/**
 * Compose bloom and linear HDR before OutputShader's tone mapping. High
 * uses the pass for its final output or history resolve. Desktop Auto feeds
 * its result into FXAA, so the scene and sky must be distinct from that target.
 */
export class AdventureBloomOutputPass extends OutputPass {
 private bloomTexture:THREE.Texture|null=null;

 constructor(ridgeLayer?: RidgeLayer){
  super();
  this.needsSwap=true;
  const material=this.material as THREE.RawShaderMaterial;
  material.uniforms.tBloom={value:null};
  material.uniforms.bloomEnabled={value:0};
  material.fragmentShader=ridgeLayer ? withRidgeLayer(COMBINED_FRAGMENT, 'gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor.rgb') : COMBINED_FRAGMENT;
  if (ridgeLayer) Object.assign(material.uniforms, ridgeLayer);
  material.uniforms.previousColor={value:null};
  material.uniforms.previousDepth={value:null};
  material.uniforms.currentDepth={value:null};
  material.uniforms.clipToPrevious={value:new THREE.Matrix4()};
  material.uniforms.useTemporal={value:false};
  material.uniforms.steadyCoverage={value:false};
  material.uniforms.reconstructScene={value:false};
  material.uniforms.edgeAwareScene={value:false};
  material.uniforms.sceneTexels={value:new THREE.Vector2(1,1)};
  material.fragmentShader=material.fragmentShader
   .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n'+TEMPORAL_FUNCTION+SCENE_RECONSTRUCTION)
   .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `
    gl_FragColor = reconstructScene
      ? sampleReconstructedScene(vUv)
      : texture2D( tDiffuse, vUv );
    if(useTemporal)gl_FragColor.rgb=reusePreviousSample(gl_FragColor.rgb,vUv);`);

  material.needsUpdate=true;
 }

 setBloomTexture(texture:THREE.Texture|null){
  this.bloomTexture=texture;
  const uniforms=(this.material as THREE.RawShaderMaterial).uniforms;
  uniforms.tBloom.value=texture;
  uniforms.bloomEnabled.value=texture?1:0;
 }

 getBloomTexture(){return this.bloomTexture;}

 setReconstruction(enabled:boolean,edgeAware=false){
  this.material.uniforms.reconstructScene.value=enabled;
  this.material.uniforms.edgeAwareScene.value=edgeAware;
 }

 setTemporalFrame(previous:THREE.Texture|null, previousDepth:THREE.DepthTexture|null,
   currentDepth:THREE.DepthTexture|null, reprojection:THREE.Matrix4|null,steady=false){
  const uniforms=(this.material as THREE.RawShaderMaterial).uniforms;
  uniforms.previousColor.value=previous;
  uniforms.previousDepth.value=previousDepth;
  uniforms.currentDepth.value=currentDepth;
  uniforms.useTemporal.value=Boolean(previous&&previousDepth&&currentDepth&&reprojection);
  uniforms.steadyCoverage.value=steady;
  if(reprojection)uniforms.clipToPrevious.value.copy(reprojection);
 }


 override render(renderer:THREE.WebGLRenderer,writeBuffer:THREE.WebGLRenderTarget,readBuffer:THREE.WebGLRenderTarget,deltaTime:number,maskActive:boolean){
  const uniforms=(this.material as THREE.RawShaderMaterial).uniforms;
  uniforms.tBloom.value=this.bloomTexture;
  uniforms.bloomEnabled.value=this.bloomTexture?1:0;
  if(uniforms.reconstructScene.value)uniforms.sceneTexels.value.set(readBuffer.width,readBuffer.height);
  super.render(renderer,writeBuffer,readBuffer,deltaTime,maskActive);
 }

 override dispose(){
  this.setBloomTexture(null);
  super.dispose();
 }
}
