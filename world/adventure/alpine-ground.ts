import * as THREE from 'three';
import {GROUND_MASK_RESOLUTION, GROUND_WEATHER_RESOLUTION, prepareGroundMasks, type GroundMasks} from './ground-masks';
import type {AlphaCopy, TextureAlphaPacker, TextureAlphaProgress} from './pack-texture-alpha';
import type {LoadBootstrapTexture,RegisterTexture} from './progressive-textures';
import {usesCompressedGroundMap} from './compressed-world-textures';
import type {RainforestSurfaces} from './rainforest-materials';
import {forestBounceFragment,forestBounceVertex} from './forest-light';

/** The grass grows from a matching mineral/moss bed, with soft natural margins. */
export function applyAlpineGround(
 material:THREE.MeshStandardMaterial,
 patches:readonly {x:number;z:number;radius:number}[],
 loadTexture:LoadBootstrapTexture,
 textures:THREE.Texture[],
 forest:RainforestSurfaces,
 clock:{value:number},
 registerTexture?:RegisterTexture,
 preparedMasks?:GroundMasks,
) {
 const maps=preparedMasks??prepareGroundMasks(patches);
 const mask=new THREE.DataTexture(maps.mask,GROUND_MASK_RESOLUTION,GROUND_MASK_RESOLUTION,THREE.RedFormat);
 const weatherTexture=new THREE.DataTexture(maps.weather,GROUND_WEATHER_RESOLUTION,GROUND_WEATHER_RESOLUTION,THREE.RGBAFormat);
 for (const texture of [mask,weatherTexture]) {
  texture.minFilter=texture.magFilter=THREE.LinearFilter;
  texture.needsUpdate=true;
  textures.push(texture);
 }
 const available={value:0};let loaded=0;
 const loadedMap=()=>{loaded++;if(loaded===3)available.value=1;};
 const diffuse=loadTexture('/textures/alpine-ground/aerial_grass_rock_diff_2k_runtime.webp',loadedMap);
 const normal=loadTexture('/textures/alpine-ground/aerial_grass_rock_nor_gl_2k.jpg',loadedMap);
 const arm=loadTexture('/textures/alpine-ground/aerial_grass_rock_arm_2k.jpg',loadedMap);
 const {moss,mossReady}=forest;
 registerTexture?.(diffuse,'/textures/alpine-ground/aerial_grass_rock_diff_2k_runtime.webp');
 registerTexture?.(normal,'/textures/alpine-ground/aerial_grass_rock_nor_gl_2k.jpg');
 registerTexture?.(arm,'/textures/alpine-ground/aerial_grass_rock_arm_2k.jpg');
 diffuse.colorSpace=THREE.SRGBColorSpace;
 for(const texture of [diffuse,normal,arm]){texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=8;textures.push(texture);}
 normal.anisotropy=material.normalMap?.anisotropy??8;
 const packedChannels={value:false};
 const previous=material.onBeforeCompile;
 material.onBeforeCompile=(shader,renderer)=>{
  previous(shader,renderer);
  Object.assign(shader.uniforms,{uGroundMask:{value:mask},uGroundWeather:{value:weatherTexture},uAlpineDiffuse:{value:diffuse},uAlpineNormal:{value:normal},uAlpineArm:{value:arm},uAlpineReady:available,uPackedGroundChannels:packedChannels});
  shader.uniforms.uForestMoss={value:moss};
  shader.uniforms.uMossReady=mossReady;
  shader.uniforms.uGroundTime=clock;
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
   varying vec3 vTerrainWorld;
   varying float vCliffExposure;
   ${forestBounceVertex}
  `).replace('#include <begin_vertex>',`#include <begin_vertex>
   vTerrainWorld=(modelMatrix*vec4(transformed,1.)).xyz;
   // Expose the existing bedrock on the steep outer face only.
   vCliffExposure=smoothstep(50.*50.,52.*52.,dot(position.xz,position.xz))*(1.-smoothstep(.43,.84,normal.y));
   vForestBounce=forestBounceAt(vTerrainWorld);
  `);
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
   varying vec3 vTerrainWorld;
   varying float vCliffExposure;
   ${forestBounceFragment}
   uniform sampler2D uGroundMask; uniform sampler2D uGroundWeather; uniform sampler2D uAlpineDiffuse;
   uniform sampler2D uAlpineNormal; uniform sampler2D uAlpineArm;
   uniform sampler2D uForestMoss; uniform float uMossReady;
   uniform float uGroundTime;
   uniform float uAlpineReady; uniform bool uPackedGroundChannels;
  `).replace('#include <map_fragment>',`#include <map_fragment>
   vec2 alpineUv=vec2(vTerrainWorld.x,-vTerrainWorld.z)*.32;
   float rawGround=texture2D(uGroundMask,vTerrainWorld.xz/180.+.5).r;
   vec4 mineralWeather=texture2D(uGroundWeather,vTerrainWorld.xz/180.+.5);
   float wornShoulder=mineralWeather.g;
   float wetBank=mineralWeather.b;
   float mineralBed=mix(.64,.96,smoothstep(.20,.80,mineralWeather.r))*(1.-wornShoulder*.87);
   float alpineWeight=max(mineralBed,smoothstep(.04,.96,rawGround))*uAlpineReady*(1.-wetBank*.82);
   alpineWeight*=1.-vCliffExposure*(.85+.15*mineralWeather.r);
   float mossEdge=smoothstep(.04,.42,rawGround)*(1.-smoothstep(.55,.92,rawGround));
   vec4 alpinePhoto=texture2D(uAlpineDiffuse,alpineUv);
   #ifdef USE_NORMALMAP_TANGENTSPACE
    vec4 rockNormalSample=texture2D(normalMap,vNormalMapUv);
    vec4 alpineNormalSample=texture2D(uAlpineNormal,alpineUv);
    vec3 alpineArm;
    if(uPackedGroundChannels) alpineArm=vec3(alpinePhoto.a,alpineNormalSample.a,0.);
    else alpineArm=texture2D(uAlpineArm,alpineUv).rgb;
   #else
    vec3 alpineArm=texture2D(uAlpineArm,alpineUv).rgb;
   #endif
   vec3 alpineColor=alpinePhoto.rgb;
   float alpineLuma=dot(alpineColor,vec3(.2126,.7152,.0722));
   float canopyFloor=smoothstep(.18,.82,mineralWeather.r);
   vec3 mossBed=mix(vec3(.023,.108,.051),vec3(.128,.305,.040),canopyFloor);
   mossBed=mix(mossBed,vec3(.047,.205,.108),mossEdge*.60);
   alpineColor=mix(alpineColor*vec3(.63,1.15,.68),mossBed*(.72+2.0*alpineLuma),.80);
   float mossHeight=0.;
   if(uMossReady>.5){
    vec2 mossUv=mat2(.886,.464,-.464,.886)*alpineUv*1.67;
    vec3 mossPhoto=texture2D(uForestMoss,mossUv).rgb;
    mossHeight=dot(mossPhoto,vec3(.2126,.7152,.0722));
    vec3 forestLoam=mossPhoto*mix(vec3(.89,1.32,1.13),vec3(1.74,1.77,1.14),canopyFloor);
    forestLoam+=mossBed*(.25+.39*smoothstep(.012,.18,mossHeight));
    float cover=(1.-smoothstep(.27,.91,wornShoulder))*(.63+.28*canopyFloor);
    alpineColor=mix(alpineColor,forestLoam,cover*(1.-wetBank*.48));
   }
   // Keep photographed grain, but separate neutral mineral ground from the
   // warm paving and muted green vegetation instead of tinting all three brown.
   float mineralLuma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
   diffuseColor.rgb=mix(vec3(mineralLuma),diffuseColor.rgb,.58);
   vec3 sediment=mix(vec3(.84,.96,1.08),vec3(1.04,1.025,.94),smoothstep(.2,.8,mineralWeather.r));
   diffuseColor.rgb*=mix(vec3(1.),sediment,.82);
   // Reuse the baked trail-wear channel for a quiet mineral shoulder. Keep
   // the contrast narrow so the path reads as worn ground, not a painted band.
   float shoulderWear=smoothstep(.08,.78,wornShoulder);
   float shoulderEdge=shoulderWear*(1.-smoothstep(.72,.98,wornShoulder));
   diffuseColor.rgb*=mix(vec3(1.),vec3(1.19,1.10,.96),shoulderWear*.78);
   diffuseColor.rgb*=mix(vec3(1.),vec3(.91,.99,1.035),shoulderEdge*.52);
   vec3 loam=mix(vec3(.65,.89,.68),vec3(.88,1.04,.73),canopyFloor);
   diffuseColor.rgb*=mix(loam,vec3(1.0),max(shoulderWear,wetBank));
   diffuseColor.rgb=mix(diffuseColor.rgb,alpineColor*(.75+.25*alpineArm.r),alpineWeight);
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.88,1.06,.91),mossEdge*.45);
   diffuseColor.rgb*=mix(vec3(1.),vec3(.76,.88,.82),wetBank);
   float submerged=smoothstep(.23,.78,mineralWeather.a);
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.08,1.17,.94)+vec3(.014,.022,.012),submerged*.68);
   // Break up the forest floor: damp hollows, drier rises and scattered leaf
   // litter, so the ground stops reading as one flat green slab.
   float dampPatch=.5+.5*sin(vTerrainWorld.x*1.7+sin(vTerrainWorld.z*2.3)*1.2)*cos(vTerrainWorld.z*1.9+sin(vTerrainWorld.x*1.1)*1.5);
   float litterFleck=.5+.5*sin(vTerrainWorld.x*6.1+vTerrainWorld.z*4.7+sin(vTerrainWorld.z*7.3)*.8);
   diffuseColor.rgb*=mix(vec3(1.07,1.05,.97),vec3(.79,.90,.86),smoothstep(.35,.75,dampPatch));
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.30,1.02,.68),smoothstep(.72,.96,litterFleck)*.24*(1.-shoulderWear));
  `).replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
   irradiance += forestBounce() * (1. - submerged * .72);
  `).replace('#include <normal_fragment_maps>',`${THREE.ShaderChunk.normal_fragment_maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz', 'vec3 mapN = rockNormalSample.xyz')}
   #ifdef USE_NORMALMAP_TANGENTSPACE
    vec3 alpineN=alpineNormalSample.xyz*2.-1.;
    alpineN.xy*=.8;
    normal=normalize(mix(normal,normalize(tbn*alpineN),alpineWeight));
   #endif
  `).replace('#include <roughnessmap_fragment>',`
   #if defined(USE_NORMALMAP_TANGENTSPACE) && defined(USE_ROUGHNESSMAP)
    float rockRoughness;
    if(uPackedGroundChannels) rockRoughness=rockNormalSample.a;
    else rockRoughness=texture2D(roughnessMap,vRoughnessMapUv).g;
    float roughnessFactor=roughness*rockRoughness;
   #else
    #include <roughnessmap_fragment>
   #endif
   roughnessFactor=mix(roughnessFactor,max(.82,alpineArm.g-mossHeight*.22),alpineWeight);
   roughnessFactor=mix(roughnessFactor,.52,wetBank*.74);
   roughnessFactor=clamp(roughnessFactor+shoulderWear*.035-mossEdge*.012,.0,1.);
  `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
   if(submerged>.001){
    vec2 caustic=vTerrainWorld.xz;
    float first=dot(caustic,vec2(4.11,2.19))+uGroundTime*.49;
    float second=dot(caustic,vec2(-2.02,4.93))-uGroundTime*.64;
    float curvedA=abs(sin(first+.92*sin(second))+.51*sin(2.1*second-.37*first));
    float curvedB=abs(sin(second+1.04*cos(first))+.42*cos(first*1.9+.44*second));
    float edgeAA=clamp(length(cameraPosition-vTerrainWorld)*.014,.012,.45);
    float bands=1.-smoothstep(.030,.085+edgeAA,min(curvedA,curvedB));
    float breaks=smoothstep(-.26,.80,sin(first*.63+second*.51+.78*sin(second*.31)));
    float illumination=.35+.65*smoothstep(-.58,.68,sin(dot(caustic,vec2(.72,-.91))+.38*sin(first*.41)));
    totalEmissiveRadiance+=vec3(.068,.118,.095)*bands*breaks*illumination*submerged*(1.-smoothstep(.24,.45,edgeAA));
   }
  `);
 };
 material.customProgramCacheKey=()=> 'rainforest-moss-loam-with-caustics';

 return function prepareGroundChannels(renderer: THREE.WebGLRenderer, packer: TextureAlphaPacker): TextureAlphaProgress {
   if (packedChannels.value) return 'packed';
   const stoneNormal = material.normalMap, stoneProperties = material.roughnessMap;
   if (!stoneNormal || !stoneProperties || !available.value) return 'original';
   if ([stoneNormal, normal, diffuse].every(usesCompressedGroundMap)) {
     packedChannels.value = true;
     return 'packed';
   }
   const pairs = [
     [stoneNormal, stoneProperties, 1],
     [normal, arm, 1],
     [diffuse, arm, 0],
   ] as const;
   const copies: AlphaCopy[] = [];
   const resident = (texture: THREE.Texture) => {
     const storage = renderer.properties.get(texture) as {__webglTexture?: WebGLTexture; __version?: number};
     return storage.__version === texture.version ? storage.__webglTexture : undefined;
   };
   type ImageDimensions = {width:number; height:number};
   for (const [target, source, channel] of pairs) {
     const a = target.image as ImageDimensions | null, b = source.image as ImageDimensions | null;
     if (!a || !b || a.width !== b.width || a.height !== b.height || !a.width || !a.height) return 'original';
     // Each mip is copied by texel. Packed roughness then follows its normal
     // sampler, while occlusion in the albedo keeps the color filter.
     const packedRoughness = target === stoneNormal || target === normal;
     const matchingFilter = target.anisotropy === source.anisotropy ||
       (packedRoughness && target.anisotropy < source.anisotropy);
     if (target.format !== THREE.RGBAFormat || target.type !== THREE.UnsignedByteType ||
         !target.generateMipmaps || !source.generateMipmaps || target.flipY !== source.flipY ||
         !matchingFilter || !target.repeat.equals(source.repeat)) return 'original';
     const targetHandle = resident(target), sourceHandle = resident(source);
     if (!targetHandle || !sourceHandle) return 'pending';
     copies.push({target:targetHandle, source:sourceHandle, width:a.width, height:a.height, channel});
   }
   const result = packer.advance(copies);
   packedChannels.value = result === 'packed';
   return result;
 };
}
