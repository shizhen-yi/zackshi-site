import * as THREE from 'three';
import type {LoadBootstrapTexture} from './progressive-textures';

function loadRepeating(
  loadTexture: LoadBootstrapTexture,
  textures: THREE.Texture[],
  name: string,
  colorSpace: string,
  anisotropy: number,
  onLoad?: () => void,
) {
  const texture = loadTexture(`/textures/rainforest/${name}.webp`, onLoad);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  texture.anisotropy = anisotropy;
  textures.push(texture);
  return texture;
}

export function loadRainforestSurfaces(loadTexture: LoadBootstrapTexture, textures: THREE.Texture[]) {
  const mossReady = {value:0};
  const moss = loadRepeating(loadTexture, textures, 'moss-loam', THREE.SRGBColorSpace, 8, () => {mossReady.value=1;});
  const bark = loadRepeating(loadTexture, textures, 'old-growth-bark', THREE.SRGBColorSpace, 4);
  const barkNormal = loadRepeating(loadTexture, textures, 'old-growth-normal', THREE.NoColorSpace, 4);
  const springReflectionReady = {value:0};
  // The springs can use their analytic sky while this small atlas is loading.
  const springReflections = new THREE.TextureLoader().load('/textures/rainforest/spring-reflections.webp',
    () => {springReflectionReady.value=1;});
  springReflections.wrapS = THREE.RepeatWrapping;
  springReflections.flipY = false;
  springReflections.minFilter = THREE.LinearFilter;
  springReflections.generateMipmaps = false;
  textures.push(springReflections);
  return {moss, mossReady, bark, barkNormal, springReflections, springReflectionReady};
}

export type RainforestSurfaces = ReturnType<typeof loadRainforestSurfaces>;

export function makeBarkMaterial(bark: THREE.Texture, normal: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors:true, map:bark, normalMap:normal, normalScale:new THREE.Vector2(.86,.86),
    roughness:.91, envMapIntensity:.34,
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec3 barkScan = texture2D(map, vMapUv).rgb;
        diffuseColor.rgb *= mix(vec3(.29), barkScan * 2.45, .89);
      #else
        diffuseColor.rgb *= vec3(.32,.35,.27);
      #endif
    `).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      #ifdef USE_MAP
        float barkGrain = dot(barkScan, vec3(.2126,.7152,.0722));
        roughnessFactor *= mix(.83,1.,smoothstep(.045,.22,barkGrain));
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'rainforest-scanned-bark';
  return material;
}

/** Moss grows on upward-facing stone, with less growth on freshly exposed faces. */
export function weatherForestRock(material: THREE.MeshStandardMaterial, forest: RainforestSurfaces) {
  const previous = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.uRockMoss = {value:forest.moss};
    shader.uniforms.uRockMossReady = forest.mossReady;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vWeatherPoint;
    `).replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 weatherPoint = vec4(transformed,1.);
      #ifdef USE_INSTANCING
        weatherPoint = instanceMatrix * weatherPoint;
      #endif
      vWeatherPoint = (modelMatrix * weatherPoint).xyz;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWeatherPoint;
      uniform sampler2D uRockMoss;
      uniform float uRockMossReady;
    `).replace('#include <color_fragment>', `#include <color_fragment>
      float mossCoverage = 0.;
      if(uRockMossReady > .5){
        vec3 face = normalize(cross(dFdx(vWeatherPoint),dFdy(vWeatherPoint)));
        vec2 point = vWeatherPoint.xz;
        vec3 mossPhoto = texture2D(uRockMoss,point*.58).rgb;
        float spores = .5+.5*sin(point.x*1.77+.83*sin(point.y*2.1))*cos(point.y*1.71+point.x*.48);
        float pigment = dot(mossPhoto,vec3(.2126,.7152,.0722));
        mossCoverage = smoothstep(.24,.82,face.y+.24*spores)
          * smoothstep(.14,.84,spores+.86*pigment);
        vec3 shade = mossPhoto*vec3(1.07,1.44,1.04)+vec3(.016,.046,.016);
        diffuseColor.rgb = mix(diffuseColor.rgb,shade,mossCoverage*.91);
      }
    `).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor,.94,mossCoverage);
    `);
  };
  material.customProgramCacheKey = () => `${cacheKey}-forest-moss`;
  return material;
}
