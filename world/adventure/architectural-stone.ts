import {LatheGeometry, type MeshStandardMaterial, type Vector2} from 'three';
import {applyShrineStoneRelief, type ShrineStoneRelief, type ShrineStoneReliefOptions} from './shrine-stone-relief';

/** Planar dressed faces retain the bevel normals at each horizontal joint. */
export function dressedPillarGeometry(profile: Vector2[], faces: number) {
 const lathe = new LatheGeometry(profile,faces);
 const geometry = lathe.toNonIndexed();
 lathe.dispose();
 const positions = geometry.getAttribute('position');
 const normals = geometry.getAttribute('normal');
 const uv = geometry.getAttribute('uv');
 const height = profile[profile.length-1].y;
 for (let i=0; i<positions.count; i+=3) {
  const u = (uv.getX(i)+uv.getX(i+1)+uv.getX(i+2))/3;
  const bearing = (Math.floor(u*faces)+.5)*2*Math.PI/faces;
  for (let j=i; j<i+3; j++) {
   const radial = Math.hypot(normals.getX(j),normals.getZ(j));
   normals.setXYZ(j,radial*Math.sin(bearing),normals.getY(j),radial*Math.cos(bearing));
   // Keep the same grain scale on a broad block as on its narrow bevel.
   uv.setY(j,positions.getY(j)/height);
  }
 }
 return geometry;
}

/** A shared mineral/contact mask makes colour, roughness and relief agree.
 * Reuses the existing rock sample; no extra texture, draw or network asset. */
export function applyArchitecturalStone(
 material:MeshStandardMaterial,
 footingHeight:number,
 shrineRelief?:ShrineStoneRelief,
 reliefOptions?:ShrineStoneReliefOptions,
) {
 const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  previous.call(material,shader,renderer);
  shader.uniforms.uStoneFooting={value:footingHeight};
  shader.vertexShader=shader.vertexShader
   .replace('#include <common>','#include <common>\nvarying vec3 vDressedStoneWorld;')
   .replace('#include <project_vertex>',`#include <project_vertex>
    vec4 dressedStonePosition=vec4(transformed,1.0);
    #ifdef USE_INSTANCING
     dressedStonePosition=instanceMatrix*dressedStonePosition;
    #endif
    vDressedStoneWorld=(modelMatrix*dressedStonePosition).xyz;
   `);
  shader.fragmentShader=shader.fragmentShader
   .replace('#include <common>',`#include <common>
    varying vec3 vDressedStoneWorld;
    uniform float uStoneFooting;
    float stoneContact; float stoneGrain;
   `)
   .replace('#include <map_fragment>',`vec3 blockColor=diffuseColor.rgb;
    #include <map_fragment>
    stoneGrain=.5;
    #ifdef USE_MAP
     stoneGrain=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
     // Reuse the dark valley rock scan as limestone grain. The lighter
     // mineral body is still shaded by the normal map and the canopy.
     float grain=smoothstep(.055,.32,stoneGrain);
     float limestone=.32+.42*grain;
     diffuseColor.rgb=mix(blockColor*limestone,diffuseColor.rgb,.12);
    #endif
    // Broad deposits cross block boundaries; fine erosion follows the
    // existing scan, keeping all close-range stone detail intact.
    vec3 stoneP=vDressedStoneWorld;
    float mineral=.5+.24*sin(stoneP.x*.71+stoneP.z*.47+sin(stoneP.y*.53)*1.4)
                     +.21*sin(stoneP.y*.83-stoneP.z*.29+sin(stoneP.x*.37));
    float mineralBand=smoothstep(.17,.83,mineral+(stoneGrain-.5)*.4);
    float aboveFooting=max(0.,stoneP.y-uStoneFooting);
    stoneContact=(1.-smoothstep(.12,1.55,aboveFooting))
                 *smoothstep(.2,.78,mineral+(stoneGrain-.5)*.65);
    vec3 mineralTint=mix(vec3(.91,.98,1.055),vec3(1.10,1.035,.91),mineralBand);
    diffuseColor.rgb*=mineralTint;
    diffuseColor.rgb*=mix(vec3(1.),vec3(.62,.77,.63),stoneContact*.72);
   `)
   .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    roughnessFactor=clamp(roughnessFactor-.065*(1.-stoneGrain)-stoneContact*.10,.76,.98);
   `)
   .replace('#include <normal_fragment_maps>',`vec3 stoneSurfaceNormal=normal;
    #include <normal_fragment_maps>
    normal=normalize(mix(stoneSurfaceNormal,normal,1.-stoneContact*.18));
   `);
 };
 material.customProgramCacheKey=()=>`${key}-architectural-mineral-contact-v2`;
 if (shrineRelief) applyShrineStoneRelief(material, shrineRelief, reliefOptions);
}
