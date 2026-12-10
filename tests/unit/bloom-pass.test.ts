import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {AdventureBloomPass, compositeBaseAndBloom} from '../../world/adventure/bloom-pass';
import {AdventureBloomOutputPass} from '../../world/adventure/bloom-output-pass';
import {AdventureScenePass} from '../../world/adventure/scene-pass';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';

function composerFixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(64, 64, {type: THREE.HalfFloatType});
  const clearColor = new THREE.Color(); let clearAlpha = 1;
  const log: {object: THREE.Object3D; target: THREE.WebGLRenderTarget | null; material?: THREE.Material}[] = [];
  let targetBinding: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1, outputColorSpace: THREE.SRGBColorSpace,
    getPixelRatio: () => 1, getSize: (size: THREE.Vector2) => size.set(64, 64),
    getRenderTarget: () => targetBinding, setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {targetBinding = next;},
    getClearColor: (color: THREE.Color) => color.copy(clearColor), getClearAlpha: () => clearAlpha,
    setClearColor: (color: THREE.Color | number, alpha = 1) => {clearColor.set(color); clearAlpha = alpha;},
    clear: () => {}, render: (object: THREE.Object3D) => {log.push({object, target: targetBinding, material: (object as THREE.Mesh).material as THREE.Material});},
  };
  const composer = new EffectComposer(renderer as unknown as THREE.WebGLRenderer, target);
  const scenePass = new AdventureScenePass(scene, camera);
  const bloom = new AdventureBloomPass(new THREE.Vector2(64, 64), .22, .5, 1.14);
  const output = new OutputPass();
  const fusedOutput = new AdventureBloomOutputPass(); fusedOutput.enabled = false;
  const fxaa = new ShaderPass(FXAAShader);
  composer.addPass(scenePass); composer.addPass(bloom); composer.addPass(output); composer.addPass(fusedOutput); composer.addPass(fxaa);
  const configure = (high: boolean) => {
    scenePass.setDirectMsaa(high); scenePass.setSamples(high ? 4 : 0);
    bloom.setDirectComposite(high); output.needsSwap = !high; fxaa.enabled = !high;
    // The current write/read roles, not renderTarget1/renderTarget2 names,
    // determine which target must carry the scene MSAA allocation.
    composer.writeBuffer.samples = high ? 4 : 0;
    composer.readBuffer.samples = 0;
  };
  return {scene, composer, scenePass, bloom, output, fusedOutput, fxaa, renderer, log, configure, dispose: () => {composer.dispose(); scenePass.dispose(); bloom.dispose(); output.dispose(); fusedOutput.dispose(); fxaa.dispose();}};
}

describe('single-sample bloom composite contract', () => {
  it('keeps every bloom-only target depth-free through resize and packed toggles', () => {
    const bloom = new AdventureBloomPass(new THREE.Vector2(640, 360), .22, .5, 1.14);
    const targets = () => [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical];
    const expectDepthFree = () => expect(targets().every(target => target.depthBuffer === false)).toBe(true);

    expectDepthFree();
    bloom.setSize(1280, 720);
    expectDepthFree();
    bloom.setPackedHDR(true);
    expectDepthFree();
    bloom.setSize(960, 540);
    expectDepthFree();
    bloom.setPackedHDR(false);
    expectDepthFree();
    bloom.dispose();
  });

  it('adds RGB and alpha like premultiplied r184 AdditiveBlending on float targets', () => {
    const result = compositeBaseAndBloom([.2, .3, .4, .8], [.1, .2, .3, .7]);
    expect(result[0]).toBeCloseTo(.3); expect(result[1]).toBeCloseTo(.5); expect(result[2]).toBeCloseTo(.7); expect(result[3]).toBeCloseTo(1.5);
  });

  it('direct mode writes the final base-plus-glow result to the Composer write buffer', () => {
    const direct = new AdventureBloomPass(new THREE.Vector2(640, 360), .22, .5, 1.14, {directComposite: true});
    expect(direct.needsSwap).toBe(true);
    expect(direct.snapshot()).toEqual({directComposite: true, outputComposite: false, pairedBlur: false, packedHDR: false, intermediateFormat: 'RGBA16F', needsSwap: true, finalDestination: 'writeBuffer', alpha: 'float-additive'});
    direct.setPackedHDR(true);
    expect(direct.snapshot().intermediateFormat).toBe('R11G11B10F');
    const bright = direct.renderTargetBright, alphaTarget = direct.renderTargetsHorizontal[0];
    const vertical = direct.renderTargetsVertical.map(target => target.texture);
    expect(direct.renderTargetBright.texture.type).toBe(THREE.UnsignedInt101111Type);
    expect(direct.renderTargetBright.texture.format).toBe(THREE.RGBFormat);
    expect(direct.renderTargetsHorizontal[0].texture.type).toBe(THREE.HalfFloatType);
    expect(direct.renderTargetsHorizontal[0].texture.format).toBe(THREE.RGBAFormat);
    expect(direct.renderTargetsHorizontal.slice(1).every(target => target.texture.type === THREE.UnsignedInt101111Type)).toBe(true);
    expect(direct.renderTargetsVertical.every(target => target.texture.type === THREE.UnsignedInt101111Type)).toBe(true);
    expect(direct.renderTargetBright.depthBuffer).toBe(false);
    expect(direct.renderTargetBright).toBe(bright);
    expect(direct.renderTargetsHorizontal[0]).toBe(alphaTarget);
    expect(direct.renderTargetsVertical.map(target => target.texture)).toEqual(vertical);
    expect((direct as unknown as {compositeMaterial: THREE.ShaderMaterial}).compositeMaterial.uniforms.blurTexture1.value).toBe(vertical[0]);
    direct.setPackedHDR(false);
    expect(direct.snapshot().intermediateFormat).toBe('RGBA16F');
    expect(direct.renderTargetBright).toBe(bright);
    expect(direct.renderTargetsHorizontal[0]).toBe(alphaTarget);
    expect(direct.renderTargetsHorizontal.every(target => target.texture.type === THREE.HalfFloatType)).toBe(true);
    expect(direct.renderTargetsVertical.every(target => target.texture.type === THREE.HalfFloatType)).toBe(true);
    direct.setDirectComposite(false);
    expect(direct.needsSwap).toBe(false);
    expect(direct.snapshot().finalDestination).toBe('readBuffer');
    direct.setOutputComposite(true);
    expect(direct.needsSwap).toBe(false);
    expect(direct.snapshot().finalDestination).toBe('outputPass');
    expect(direct.getBloomTexture()).toBe(direct.renderTargetsHorizontal[0].texture);
    direct.setSize(800, 400);
    expect(direct.renderTargetBright.width).toBe(400);
    expect(direct.renderTargetBright.height).toBe(200);
    direct.setSize(640, 320);
    expect(direct.renderTargetBright.width).toBe(320);
    expect(direct.renderTargetBright.height).toBe(160);
    direct.setPairedBlur(true);
    const internals = direct as unknown as {separableBlurMaterials: THREE.ShaderMaterial[]; pairedBlurMaterials: THREE.ShaderMaterial[]};
    expect(internals.separableBlurMaterials[1].fragmentShader).toContain('i ++');
    expect(internals.pairedBlurMaterials[1].fragmentShader).toContain('pairedWeights[PAIR_COUNT]');
    expect(internals.pairedBlurMaterials[1].fragmentShader).not.toContain('/ weight');
    expect(internals.pairedBlurMaterials[1].defines?.PAIR_COUNT).toBe(5);
    expect(internals.pairedBlurMaterials[1].uniforms.pairedWeights.value).toHaveLength(5);
    expect(internals.pairedBlurMaterials[1].uniforms.pairedOffsets.value).toHaveLength(5);
    expect(internals.pairedBlurMaterials[1].uniforms.invSize.value).toBe(internals.separableBlurMaterials[1].uniforms.invSize.value);
    direct.setOutputComposite(false);
    direct.setPairedBlur(true);
    expect(direct.snapshot().pairedBlur).toBe(true);
    direct.dispose();
  });

  it('executes real Composer High→Auto→High buffer contracts for multiple frames', () => {
    const f = composerFixture();
    const renderFrames = (count: number, high: boolean) => {
      f.configure(high);
      for (let frame = 0; frame < count; frame += 1) {
        const startWrite = f.composer.writeBuffer, startRead = f.composer.readBuffer;
        const before = f.log.length; f.composer.render(); const logs = f.log.slice(before);
        const sceneDraw = logs.find(item => item.object === f.scene);
        expect(sceneDraw?.target).toBe(high ? startWrite : startRead);
        expect(sceneDraw?.target?.samples).toBe(high ? 4 : 0);
        expect(logs.some(item => item.target === null)).toBe(true);
        if (high) {
          // After the scene swap, Bloom reads the MSAA scene and writes its
          // base+glow result into the other, single-sample Composer target.
          expect(logs.filter(item => item.target === startRead).length).toBe(1);
          expect(startRead.samples).toBe(0);
        }
        expect(f.composer.writeBuffer.samples).toBe(high ? 4 : 0);
        expect(f.composer.readBuffer.samples).toBe(0);
      }
    };
    renderFrames(3, true); renderFrames(3, false); renderFrames(3, true);
    f.dispose();
  });

  it('keeps combined-output roles stable across High→Auto→High', () => {
    const f = composerFixture();
    const output = f.fusedOutput;
    const renderFrames = (count: number, high: boolean) => {
      f.configure(high);
      f.bloom.setDirectComposite(high);
      f.bloom.setOutputComposite(high);
      output.setBloomTexture(high ? f.bloom.getBloomTexture() : null);
      f.output.enabled = !high;
      f.output.needsSwap = true;
      output.enabled = high;
      output.needsSwap = true;
      f.fxaa.enabled = !high;
      for (let frame = 0; frame < count; frame += 1) {
        const startWrite = f.composer.writeBuffer, startRead = f.composer.readBuffer;
        const before = f.log.length; f.composer.render(); const logs = f.log.slice(before);
        const sceneDraw = logs.find(item => item.object === f.scene);
        expect(sceneDraw?.target).toBe(high ? startWrite : startRead);
        expect(sceneDraw?.target?.samples).toBe(high ? 4 : 0);
        if (high) expect(logs.filter(item => item.target === startRead).length).toBe(0);
        expect(logs.some(item => item.target === null)).toBe(true);
        expect(f.composer.writeBuffer.samples).toBe(high ? 4 : 0);
        expect(f.composer.readBuffer.samples).toBe(0);
      }
    };
    renderFrames(3, true); renderFrames(3, false); renderFrames(3, true);
    f.dispose();
  });

  it('selects paired only for equal-spacing axes and keeps uniforms shared after resize', () => {
    const f = composerFixture();
    f.bloom.setPairedBlur(true);
    f.bloom.setOutputComposite(true);
    const internals = f.bloom as unknown as {separableBlurMaterials: THREE.ShaderMaterial[]; pairedBlurMaterials: THREE.ShaderMaterial[]};
    const before = f.log.length;
    f.bloom.render(f.renderer as unknown as THREE.WebGLRenderer, f.composer.writeBuffer, f.composer.readBuffer, .016, false);
    const draws = f.log.slice(before).map(entry => entry.material);
    expect(draws[1]).toBe(internals.pairedBlurMaterials[0]);
    for (let i = 0; i < 5; i += 1) {
      expect(draws[2 + i * 2]).toBe(internals.pairedBlurMaterials[i]);
      expect(draws[1 + i * 2]).toBe(i === 0 ? internals.pairedBlurMaterials[i] : internals.separableBlurMaterials[i]);
    }
    f.bloom.setSize(800, 400);
    for (let i = 0; i < 5; i += 1) {
      expect(internals.pairedBlurMaterials[i].uniforms.invSize.value).toBe(internals.separableBlurMaterials[i].uniforms.invSize.value);
    }
    f.dispose();
  });
});
