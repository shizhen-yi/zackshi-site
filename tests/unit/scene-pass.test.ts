import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {AdventureScenePass} from '../../world/adventure/scene-pass';

function fixture(packed = false, supportedSamples = [4, 2]) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const pass = new AdventureScenePass(scene, camera, packed);
  const read = new THREE.WebGLRenderTarget(640, 360, {type: THREE.HalfFloatType});
  const write = read.clone();
  let target: THREE.WebGLRenderTarget | null = null;
  const draws: {object: THREE.Object3D; target: THREE.WebGLRenderTarget | null}[] = [];
  const renderer = {
    getContext: () => ({getExtension: () => ({}), getInternalformatParameter: () => new Int32Array(supportedSamples), RENDERBUFFER: 36161, R11F_G11F_B10F: 35898, SAMPLES: 32937}),
    autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    clear: vi.fn(),
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {target = next;},
    render: (object: THREE.Object3D) => {draws.push({object, target});},
  };
  return {pass, scene, read, write, draws, renderer, render: () => pass.render(renderer as unknown as THREE.WebGLRenderer, write, read, 1 / 60, false)};
}

function directFixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const pass = new AdventureScenePass(scene, camera, false, {directMsaa: true});
  const read = new THREE.WebGLRenderTarget(640, 360, {type: THREE.HalfFloatType});
  const write = read.clone(); write.samples = 4;
  let target: THREE.WebGLRenderTarget | null = null;
  const draws: {object: THREE.Object3D; target: THREE.WebGLRenderTarget | null}[] = [];
  const renderer = {
    autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    clear: vi.fn(), setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {target = next;},
    render: (object: THREE.Object3D) => {draws.push({object, target});},
  };
  return {pass, scene, read, write, draws, renderer, render: () => pass.render(renderer as unknown as THREE.WebGLRenderer, write, read, 1 / 60, false)};
}

describe('scene-only multisampling', () => {
  it('can render High directly into Composer writeBuffer and request the swap', () => {
    const f = directFixture(); f.pass.setSamples(4); f.render();
    expect(f.draws).toEqual([{object: f.scene, target: f.write}]);
    expect(f.pass.needsSwap).toBe(true);
    expect(f.pass.snapshot()).toMatchObject({directMsaa: true, needsSwap: true, sceneSamples: 4, allocated: false});
    f.pass.dispose();
  });

  it('reports the actual direct High target and resets its format when leaving High', () => {
    const f = directFixture();
    f.write.texture.type = THREE.UnsignedInt101111Type;
    f.write.texture.format = THREE.RGBFormat;
    f.pass.setSamples(4);
    f.render();
    expect(f.pass.snapshot()).toMatchObject({colorFormat: 'R11G11B10F', sceneSamples: 4, allocated: false});
    expect(f.draws).toHaveLength(1);
    f.pass.setSamples(0);
    f.render();
    expect(f.pass.snapshot()).toMatchObject({colorFormat: 'RGBA16F', sceneSamples: 0, allocated: false});
    f.pass.dispose();
  });

  it('keeps Auto direct and renders High geometry once before copying resolved HDR to the single-sample buffer', () => {
    const f = fixture(); f.pass.setSize(640, 360); f.render();
    expect(f.draws).toEqual([{object: f.scene, target: f.read}]);
    expect(f.pass.snapshot().allocated).toBe(false);
    f.draws.length = 0; f.pass.setSamples(4); f.render();
    expect(f.draws).toHaveLength(2);
    const sceneTarget = f.draws[0].target!;
    expect(f.draws[0].object).toBe(f.scene);
    expect(sceneTarget).not.toBe(f.read);
    expect(sceneTarget).toMatchObject({samples: 4, depthBuffer: true, resolveDepthBuffer: false, width: 640, height: 360});
    expect(sceneTarget.texture.type).toBe(THREE.HalfFloatType);
    expect(f.draws[1].target).toBe(f.read);
    const copyMaterial = (f.draws[1].object as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(copyMaterial.uniforms.tDiffuse.value).toBe(sceneTarget.texture);
    expect(copyMaterial.depthWrite).toBe(false);
    expect(copyMaterial.depthTest).toBe(false);
    expect(f.read.samples).toBe(0);
    expect(f.renderer.autoClear).toBe(true);
    f.pass.dispose();
  });

  it('resizes the private geometry buffer and frees it when leaving High', () => {
    const f = fixture(); f.pass.setSamples(4); f.pass.setSize(640, 360); f.render();
    const target = f.draws[0].target!, disposed = vi.fn(); target.addEventListener('dispose', disposed);
    f.pass.setSize(1440, 612);
    expect(target.width).toBe(1440); expect(target.height).toBe(612);
    const resizeDisposals = disposed.mock.calls.length;
    f.pass.setSamples(0);
    expect(disposed).toHaveBeenCalledTimes(resizeDisposals + 1);
    f.draws.length = 0; f.render();
    expect(f.draws).toEqual([{object: f.scene, target: f.read}]);
    expect(f.pass.snapshot().allocated).toBe(false);
    f.pass.dispose();
  });

  it('does not allocate an intermediate when explicitly rendering directly to screen', () => {
    const f = fixture(); f.pass.setSamples(4); f.pass.renderToScreen = true; f.render();
    expect(f.draws).toEqual([{object: f.scene, target: null}]);
    expect(f.pass.snapshot().allocated).toBe(false);
    f.pass.dispose();
  });

  it('only uses packed HDR when the requested multisample format is supported', () => {
    const supported = fixture(true); supported.pass.setSamples(4); supported.render();
    expect(supported.draws[0].target!.texture.format).toBe(THREE.RGBFormat);
    expect(supported.draws[0].target!.texture.type).toBe(THREE.UnsignedInt101111Type);
    const unsupported = fixture(true, [2]); unsupported.pass.setSamples(4); unsupported.render();
    expect(unsupported.draws[0].target!.texture.type).toBe(THREE.HalfFloatType);
    supported.pass.dispose(); unsupported.pass.dispose();
  });
});
