import * as THREE from 'three';
import type {LoadBootstrapTexture} from './progressive-textures';

export const SHRINE_STONE_ASSETS = {
  albedo: '/textures/rainforest/shrine-stone-carved.webp',
  normal: '/textures/rainforest/shrine-stone-normal.webp',
} as const;

export type ShrineStoneRelief = {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  ready: {value: number};
};

export type DeferredShrineStoneRelief = ShrineStoneRelief & {
  /** Streams carved stonework maps after startup without blocking initial world arrival. */
  load: (isDisposed?: () => boolean) => void;
};

export type ShrineStoneReliefOptions = {
  /** World-space repeat frequency of the carved shrine masonry tile (default 0.34). */
  tileScale?: number;
  /** Blend factor of carved albedo into dressed stone (0..1, default 0.36). */
  albedoMix?: number;
  /** Subtle cyan-emerald luminescence inside carved relief grooves (0..1, default 0.14). */
  grooveGlow?: number;
};

/**
 * Allocates repeating placeholder textures synchronously so architectural materials can bind
 * uniforms immediately, then populates them asynchronously when `load()` is triggered.
 */
export function createDeferredShrineStoneRelief(
  textures: THREE.Texture[],
): DeferredShrineStoneRelief {
  const ready = {value: 0};
  const albedo = new THREE.Texture();
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 4;

  const normal = new THREE.Texture();
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.colorSpace = THREE.NoColorSpace;
  normal.anisotropy = 4;

  textures.push(albedo, normal);
  let started = false;

  return {
    albedo,
    normal,
    ready,
    load(isDisposed?: () => boolean) {
      if (started || isDisposed?.()) return;
      started = true;
      let loadedCount = 0;
      const loader = new THREE.TextureLoader();
      const applyLoaded = (target: THREE.Texture) => (loaded: THREE.Texture) => {
        if (isDisposed?.()) {
          loaded.dispose();
          return;
        }
        target.image = loaded.image;
        target.needsUpdate = true;
        loaded.dispose();
        loadedCount += 1;
        if (loadedCount >= 2) ready.value = 1;
      };
      loader.load(SHRINE_STONE_ASSETS.albedo, applyLoaded(albedo));
      loader.load(SHRINE_STONE_ASSETS.normal, applyLoaded(normal));
    },
  };
}

/**
 * Loads the optional Phase 5 carved shrine stonework maps (albedo + OpenGL normal).
 * Kept opt-in so default bootstrap streaming budgets remain unchanged until enabled.
 */
export function loadShrineStoneRelief(
  loadTexture: LoadBootstrapTexture,
  textures: THREE.Texture[],
): ShrineStoneRelief {
  const ready = {value: 0};
  let loadedCount = 0;
  const markReady = () => {
    loadedCount += 1;
    if (loadedCount >= 2) ready.value = 1;
  };

  const albedo = loadTexture(SHRINE_STONE_ASSETS.albedo, markReady);
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 4;

  const normal = loadTexture(SHRINE_STONE_ASSETS.normal, markReady);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.colorSpace = THREE.NoColorSpace;
  normal.anisotropy = 4;

  textures.push(albedo, normal);
  return {albedo, normal, ready};
}

/**
 * Chains a world-space tri-planar carved shrine stonework relief layer onto an existing
 * MeshStandardMaterial (such as architectural arches and beacon pedestals).
 * Stays a clean no-op while `relief.ready.value < 0.5`.
 */
export function applyShrineStoneRelief(
  material: THREE.MeshStandardMaterial,
  relief: ShrineStoneRelief,
  options: ShrineStoneReliefOptions = {},
) {
  const tileScale = options.tileScale ?? 0.34;
  const albedoMix = options.albedoMix ?? 0.36;
  const grooveGlow = options.grooveGlow ?? 0.14;
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();

  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uShrineAlbedo = {value: relief.albedo};
    shader.uniforms.uShrineNormal = {value: relief.normal};
    shader.uniforms.uShrineReady = relief.ready;
    shader.uniforms.uShrineTileScale = {value: tileScale};
    shader.uniforms.uShrineAlbedoMix = {value: albedoMix};
    shader.uniforms.uShrineGrooveGlow = {value: grooveGlow};

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vShrineWorldPos;
        varying vec3 vShrineWorldNormal;
      `)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 shrinePos = vec4(transformed, 1.0);
        vec3 shrineNorm = objectNormal;
        #ifdef USE_INSTANCING
          shrinePos = instanceMatrix * shrinePos;
          shrineNorm = mat3(instanceMatrix) * shrineNorm;
        #endif
        vShrineWorldPos = (modelMatrix * shrinePos).xyz;
        vShrineWorldNormal = normalize(mat3(modelMatrix) * shrineNorm);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vShrineWorldPos;
        varying vec3 vShrineWorldNormal;
        uniform sampler2D uShrineAlbedo;
        uniform sampler2D uShrineNormal;
        uniform float uShrineReady;
        uniform float uShrineTileScale;
        uniform float uShrineAlbedoMix;
        uniform float uShrineGrooveGlow;
        float shrineGrooveMask;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        shrineGrooveMask = 0.0;
        if (uShrineReady > 0.5) {
          vec3 triW = abs(normalize(vShrineWorldNormal));
          triW = pow(triW, vec3(4.0));
          triW /= max(0.0001, triW.x + triW.y + triW.z);
          vec3 wp = vShrineWorldPos * uShrineTileScale;
          vec3 sx = texture2D(uShrineAlbedo, wp.zy).rgb;
          vec3 sy = texture2D(uShrineAlbedo, wp.xz).rgb;
          vec3 sz = texture2D(uShrineAlbedo, wp.xy).rgb;
          vec3 carved = sx * triW.x + sy * triW.y + sz * triW.z;
          float carvedLuma = dot(carved, vec3(0.2126, 0.7152, 0.0722));
          // Dark recessed carvings gain subtle antique patina and cyan-emerald micro-inlay.
          shrineGrooveMask = smoothstep(0.32, 0.12, carvedLuma);
          diffuseColor.rgb = mix(diffuseColor.rgb, carved * 1.12, uShrineAlbedoMix);
        }
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uShrineReady > 0.5 && uShrineGrooveGlow > 0.001) {
          totalEmissiveRadiance += vec3(0.09, 0.56, 0.48) * shrineGrooveMask * uShrineGrooveGlow;
        }
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uShrineReady > 0.5) {
          vec3 triWN = abs(normalize(vShrineWorldNormal));
          triWN = pow(triWN, vec3(4.0));
          triWN /= max(0.0001, triWN.x + triWN.y + triWN.z);
          vec3 wpN = vShrineWorldPos * uShrineTileScale;
          vec3 nx = texture2D(uShrineNormal, wpN.zy).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(uShrineNormal, wpN.xz).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(uShrineNormal, wpN.xy).xyz * 2.0 - 1.0;
          vec3 detailN = normalize(nx * triWN.x + ny * triWN.y + nz * triWN.z);
          normal = normalize(mix(normal, normalize(normal + detailN * 0.28), 0.55));
        }
      `);
  };

  material.customProgramCacheKey = () => `${key}-shrine-stone-relief-v1`;
  return material;
}
