import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {applyArchitecturalStone} from '../../world/adventure/architectural-stone';
import {
  SHRINE_STONE_ASSETS,
  applyShrineStoneRelief,
  createDeferredShrineStoneRelief,
  loadShrineStoneRelief,
} from '../../world/adventure/shrine-stone-relief';

describe('shrine stone relief material hook (Phase 5)', () => {
  it('configures repeating albedo/normal maps and marks ready only after both settle', () => {
    const callbacks: Array<() => void> = [];
    const urls: string[] = [];
    const tracked: THREE.Texture[] = [];

    const relief = loadShrineStoneRelief((url, onLoad) => {
      urls.push(url);
      if (onLoad) callbacks.push(onLoad);
      return new THREE.Texture();
    }, tracked);

    expect(urls).toEqual([SHRINE_STONE_ASSETS.albedo, SHRINE_STONE_ASSETS.normal]);
    expect(tracked).toHaveLength(2);
    expect(relief.albedo.wrapS).toBe(THREE.RepeatWrapping);
    expect(relief.albedo.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(relief.normal.wrapT).toBe(THREE.RepeatWrapping);
    expect(relief.normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(relief.ready.value).toBe(0);

    callbacks[0]();
    expect(relief.ready.value).toBe(0);
    callbacks[1]();
    expect(relief.ready.value).toBe(1);
  });

  it('chains cleanly onto applyArchitecturalStone without disturbing default shader key', () => {
    const baseMaterial = new THREE.MeshStandardMaterial();
    applyArchitecturalStone(baseMaterial, 1.2);
    const baseKey = baseMaterial.customProgramCacheKey();
    expect(baseKey).toContain('architectural-mineral-contact-v2');
    expect(baseKey).not.toContain('shrine-stone-relief');

    const reliefMaterial = new THREE.MeshStandardMaterial();
    const relief = {
      albedo: new THREE.Texture(),
      normal: new THREE.Texture(),
      ready: {value: 1},
    };
    applyArchitecturalStone(reliefMaterial, 1.2, relief, {tileScale: 0.4, albedoMix: 0.3, grooveGlow: 0.18});
    expect(reliefMaterial.customProgramCacheKey()).toContain('shrine-stone-relief-v1');

    const shader = {
      uniforms: {} as Record<string, {value: unknown}>,
      vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <map_fragment>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>',
    };
    reliefMaterial.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.uStoneFooting?.value).toBe(1.2);
    expect(shader.uniforms.uShrineAlbedo?.value).toBe(relief.albedo);
    expect(shader.uniforms.uShrineNormal?.value).toBe(relief.normal);
    expect(shader.uniforms.uShrineReady?.value).toBe(1);
    expect(shader.uniforms.uShrineTileScale?.value).toBe(0.4);
    expect(shader.fragmentShader).toContain('uShrineGrooveGlow');
    expect(shader.vertexShader).toContain('vShrineWorldPos');
  });

  it('supports standalone applyShrineStoneRelief with defaults', () => {
    const mat = new THREE.MeshStandardMaterial();
    const relief = {albedo: new THREE.Texture(), normal: new THREE.Texture(), ready: {value: 0}};
    applyShrineStoneRelief(mat, relief);
    const shader = {
      uniforms: {} as Record<string, {value: unknown}>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>',
    };
    mat.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.uShrineTileScale?.value).toBe(0.34);
    expect(shader.uniforms.uShrineAlbedoMix?.value).toBe(0.36);
    expect(shader.uniforms.uShrineGrooveGlow?.value).toBe(0.14);
  });

  it('defers texture loading until load() is called and respects disposal', () => {
    const callbacks: Array<(tex: THREE.Texture<HTMLImageElement>) => void> = [];
    const spy = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(((_url: string, onLoad?: (tex: THREE.Texture<HTMLImageElement>) => void) => {
      const tex = new THREE.Texture() as THREE.Texture<HTMLImageElement>;
      tex.image = {width: 1024, height: 1024} as HTMLImageElement;
      if (onLoad) callbacks.push(onLoad);
      return tex;
    }) as typeof THREE.TextureLoader.prototype.load);
    const tracked: THREE.Texture[] = [];
    const deferred = createDeferredShrineStoneRelief(tracked);
    expect(spy).not.toHaveBeenCalled();
    expect(tracked).toHaveLength(2);
    expect(deferred.ready.value).toBe(0);

    deferred.load();
    deferred.load(); // idempotent
    expect(spy).toHaveBeenCalledTimes(2);
    callbacks[0](Object.assign(new THREE.Texture(), {image: {width: 1024, height: 1024}}) as THREE.Texture<HTMLImageElement>);
    expect(deferred.ready.value).toBe(0);
    callbacks[1](Object.assign(new THREE.Texture(), {image: {width: 1024, height: 1024}}) as THREE.Texture<HTMLImageElement>);
    expect(deferred.ready.value).toBe(1);
    spy.mockRestore();
  });
});
