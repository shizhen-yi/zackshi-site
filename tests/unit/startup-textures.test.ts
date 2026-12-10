import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {collectStartupTextures} from '../../world/adventure/startup-textures';

function imageTexture(tag: string) {
  const texture = new THREE.Texture({tag, width: 2, height: 2} as never);
  texture.name = tag;
  return texture;
}

describe('startup texture collection', () => {
  it('collects hidden material maps, uniforms, extras, environment and background', () => {
    const scene = new THREE.Scene();
    const direct = imageTexture('direct');
    const uniform = imageTexture('uniform');
    const uniformArray = imageTexture('uniform-array');
    const extra = imageTexture('extra');
    const environment = imageTexture('environment');
    const background = imageTexture('background');
    const hidden = new THREE.Group(); hidden.visible = false;
    hidden.userData.extraTextures = [extra];
    const material = new THREE.MeshStandardMaterial({map: direct});
    const shader = new THREE.ShaderMaterial({uniforms: {uTexture: {value: uniform}, uArray: {value: [uniformArray]}}});
    hidden.add(new THREE.Mesh(new THREE.BoxGeometry(), [material, shader])); scene.add(hidden);
    scene.environment = environment; scene.background = background;

    const result = collectStartupTextures(scene);
    expect(result).toEqual([extra, direct, uniform, uniformArray, environment, background]);
  });

  it('deduplicates the same texture object but keeps clones with distinct samplers', () => {
    const scene = new THREE.Scene();
    const source = imageTexture('source');
    const clone = source.clone(); clone.name = 'clone'; clone.repeat.set(3, 2);
    const materialA = new THREE.MeshBasicMaterial({map: source});
    const materialB = new THREE.MeshBasicMaterial({map: source});
    const materialC = new THREE.MeshBasicMaterial({map: clone});
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), materialA));
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), materialB));
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), materialC));
    const result = collectStartupTextures(scene);
    expect(result).toEqual([source, clone]);
    expect(result[0]).not.toBe(result[1]);
    expect(result[1].repeat.toArray()).toEqual([3, 2]);
  });

  it('filters render-target textures and uninitialized textures without changing them', () => {
    const scene = new THREE.Scene();
    const renderTarget = new THREE.WebGLRenderTarget(4, 4);
    const unloaded = new THREE.Texture();
    const good = imageTexture('good');
    renderTarget.texture.image = {width: 4, height: 4} as never;
    scene.userData.extraTextures = [renderTarget.texture, unloaded, good];
    const before = {wrapS: good.wrapS, repeat: good.repeat.toArray(), colorSpace: good.colorSpace, source: good.source};
    const result = collectStartupTextures(scene);
    expect(result).toEqual([good]);
    expect(good.wrapS).toBe(before.wrapS); expect(good.repeat.toArray()).toEqual(before.repeat);
    expect(good.colorSpace).toBe(before.colorSpace); expect(good.source).toBe(before.source);
    renderTarget.dispose(); unloaded.dispose(); good.dispose();
  });
});
