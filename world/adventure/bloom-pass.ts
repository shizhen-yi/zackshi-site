import * as THREE from 'three';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {pairGaussianCoefficients, pairedGaussianFragmentShader} from './paired-gaussian';
import {withRidgeLayer, type RidgeLayer} from './ridge-handoff-pass';

export type AdventureBloomPassOptions = {
  /** Write base + glow into the single-sample Composer write buffer. */
  directComposite?: boolean;
  ridgeLayer?: RidgeLayer;
};

const FULLSCREEN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const BLUR_X = new THREE.Vector2(1, 0);
const BLUR_Y = new THREE.Vector2(0, 1);

const ARRIVAL_HALO_GLSL = `
  uniform sampler2D arrivalHalo;
  uniform vec2 arrivalHaloTexel;
  uniform bool useArrivalHalo;

  vec3 sampleArrivalHalo(vec2 uv, float lod, float spread) {
    vec2 delta = arrivalHaloTexel * spread;
    vec3 core = textureLod(arrivalHalo, uv, lod).rgb * (1.0 / 3.0);
    vec3 surround = textureLod(arrivalHalo, uv + delta, lod).rgb
      + textureLod(arrivalHalo, uv - delta, lod).rgb
      + textureLod(arrivalHalo, uv + vec2(delta.x, -delta.y), lod).rgb
      + textureLod(arrivalHalo, uv + vec2(-delta.x, delta.y), lod).rgb;
    return core + surround * (1.0 / 6.0);
  }
`;

/**
 * This is the exact RGB operation of r184's AdditiveBlending final bloom
 * composite, expressed as one output pass. r184's composite shader stores
 * bloomAlpha=max(bloom.rgb), and the premultiplied AdditiveBlending path uses
 * ONE/ONE for both RGB and alpha. Keep the alpha sum unclamped for floating
 * point render targets; the final output is opaque and does not use it.
 */
export const BASE_PLUS_BLOOM_FRAGMENT = `
  uniform sampler2D tBase;
  uniform sampler2D tBloom;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(tBase, vUv);
    vec4 glow = texture2D(tBloom, vUv);
    gl_FragColor = vec4(base.rgb + glow.rgb, base.a + glow.a);
  }
`;

export function compositeBaseAndBloom(base: readonly [number, number, number, number], glow: readonly [number, number, number, number]) {
  return [base[0] + glow[0], base[1] + glow[1], base[2] + glow[2], base[3] + glow[3]] as const;
}

type QuadOwner = {_fsQuad: FullScreenQuad};

/**
 * r184 UnrealBloomPass with an optional final composite that writes to
 * Composer's single-sample write buffer. The normal mode delegates to the
 * upstream pass unchanged; the direct mode is for the paired direct scene
 * pass and intentionally keeps all bright/mip/blur stages identical.
 */
export class AdventureBloomPass extends UnrealBloomPass {
  private directComposite: boolean;
  private outputComposite = false;
  private pairedBlur = false;
  private packedHDR = false;
  private readonly pairedBlurMaterials: THREE.ShaderMaterial[];
  private readonly finalMaterial: THREE.ShaderMaterial;
  private readonly ridgeHighPass: THREE.ShaderMaterial | undefined;
  private readonly arrivalHalo: THREE.WebGLRenderTarget | undefined;
  private useArrivalHalo = false;
  private readonly oldClearColor = new THREE.Color();

  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number, options: AdventureBloomPassOptions = {}) {
    super(resolution, strength, radius, threshold);
    if (options.ridgeLayer) {
      this.ridgeHighPass = this.materialHighPassFilter.clone();
      this.ridgeHighPass.uniforms = {...this.highPassUniforms, ...options.ridgeLayer};
      this.ridgeHighPass.fragmentShader = withRidgeLayer(this.ridgeHighPass.fragmentShader, 'vec4 texel = texture2D( tDiffuse, vUv );', 'texel.rgb');
    }
    // Each bloom target contains a single fullscreen layer. Its next pass
    // samples only the HDR color texture, so it needs no depth attachment.
    for (const target of [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical]) {
      target.depthBuffer = false;
    }
    if (options.ridgeLayer) {
      this.arrivalHalo = this.renderTargetsVertical[0].clone();
      this.arrivalHalo.texture.name = 'UnrealBloomPass.arrivalHalo';
      this.arrivalHalo.texture.minFilter = THREE.LinearMipmapLinearFilter;
      this.arrivalHalo.texture.generateMipmaps = true;
      const material = this.compositeMaterial;
      material.uniforms.arrivalHalo = {value: null};
      material.uniforms.arrivalHaloTexel = {value: new THREE.Vector2()};
      material.uniforms.useArrivalHalo = {value: false};
      material.fragmentShader = material.fragmentShader.replace('void main()', ARRIVAL_HALO_GLSL + 'void main()');
      // Keep the usual tight Gaussian. Approximate only the four broader
      // lobes using the mip chain of the same blurred highlights.
      const footprints = [[2, 5], [4, 14], [6, 35], [7, 82]];
      footprints.forEach(([lod, spread], i) => {
        const previous = `texture2D( blurTexture${i + 2}, vUv ).rgb`;
        material.fragmentShader = material.fragmentShader.replace(previous,
          `( useArrivalHalo ? sampleArrivalHalo(vUv, ${lod}.0, ${spread}.0) : ${previous} )`);
      });
    }
    this.directComposite = options.directComposite === true;
    this.needsSwap = this.directComposite;
    this.pairedBlurMaterials = this.separableBlurMaterials.map(source => {
      const coefficients = source.uniforms.gaussianCoefficients.value as number[];
      const taps = pairGaussianCoefficients(coefficients);
      return new THREE.ShaderMaterial({
        defines: {...source.defines, PAIR_COUNT: taps.length},
        uniforms: {
          ...source.uniforms,
          pairedWeights: {value: taps.map(tap => tap.weight)},
          pairedOffsets: {value: taps.map(tap => tap.offset)},
        },
        vertexShader: source.vertexShader,
        fragmentShader: pairedGaussianFragmentShader(),
      });
    });
    this.finalMaterial = new THREE.ShaderMaterial({
      uniforms: {tBase: {value: null}, tBloom: {value: null}},
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BASE_PLUS_BLOOM_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
  }

  setDirectComposite(enabled: boolean) {
    this.directComposite = enabled;
    if (!this.outputComposite) this.needsSwap = enabled;
  }

  /** Generate only the final bloom texture for AdventureBloomOutputPass. */
  setOutputComposite(enabled: boolean) {
    this.outputComposite = enabled;
    this.needsSwap = enabled ? false : this.directComposite;
  }

  getBloomTexture(): THREE.Texture {
    return this.renderTargetsHorizontal[0].texture;
  }

  setPairedBlur(enabled: boolean) { this.pairedBlur = enabled; }

  setArrivalHalo(enabled: boolean) { this.useArrivalHalo = enabled; }

  prepareArrivalHalo(renderer: THREE.WebGLRenderer) {
    if (!this.arrivalHalo || !this.packedHDR) return;
    this.arrivalHalo.setSize(this.renderTargetBright.width,this.renderTargetBright.height);
    renderer.initRenderTarget(this.arrivalHalo);
  }

  /**
   * Extraction and blur sample only RGB. Horizontal mip 0 doubles as the
   * composite destination, where UnrealBloom stores max(rgb) in alpha.
   */
  setPackedHDR(enabled: boolean) {
    if (this.packedHDR === enabled) return;
    this.packedHDR = enabled;
    const type = enabled ? THREE.UnsignedInt101111Type : THREE.HalfFloatType;
    const format = enabled ? THREE.RGBFormat : THREE.RGBAFormat;
    const targets = [this.renderTargetBright, ...this.renderTargetsHorizontal.slice(1), ...this.renderTargetsVertical];
    if (this.arrivalHalo) targets.push(this.arrivalHalo);
    for (const target of targets) {
      target.dispose();
      target.texture.type = type;
      target.texture.format = format;
    }
  }

  snapshot() {
    return {directComposite: this.directComposite, outputComposite: this.outputComposite, pairedBlur: this.pairedBlur, packedHDR: this.packedHDR, intermediateFormat: this.packedHDR ? 'R11G11B10F' : 'RGBA16F', needsSwap: this.needsSwap, finalDestination: this.outputComposite ? 'outputPass' : this.directComposite ? 'writeBuffer' : 'readBuffer', alpha: 'float-additive'} as const;
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean) {
    if (this.outputComposite) {
      this.renderBloomOnly(renderer, readBuffer, maskActive);
      return;
    }
    if (!this.directComposite) {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      return;
    }

    const quad = (this as unknown as QuadOwner)._fsQuad;
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.getClearColor(this.oldClearColor);
    const oldClearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(this.clearColor, 0);
    if (maskActive) renderer.state.buffers.stencil.setTest(false);

    try {
      this.renderBloomStages(renderer, readBuffer, quad);
      if (maskActive) renderer.state.buffers.stencil.setTest(true);
      this.finalMaterial.uniforms.tBase.value = readBuffer.texture;
      this.finalMaterial.uniforms.tBloom.value = this.renderTargetsHorizontal[0].texture;
      quad.material = this.finalMaterial;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      renderer.clear();
      quad.render(renderer);
    } finally {
      if (maskActive) renderer.state.buffers.stencil.setTest(true);
      renderer.setClearColor(this.oldClearColor, oldClearAlpha);
      renderer.autoClear = oldAutoClear;
    }
  }

  private renderBloomStages(renderer: THREE.WebGLRenderer, readBuffer: THREE.WebGLRenderTarget, quad: FullScreenQuad) {
    const highPassUniforms = this.highPassUniforms as Record<string, THREE.IUniform>;
    highPassUniforms.tDiffuse.value = readBuffer.texture;
    highPassUniforms.luminosityThreshold.value = this.threshold;
    quad.material = this.outputComposite && this.ridgeHighPass ? this.ridgeHighPass : this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    quad.render(renderer);
    let inputRenderTarget = this.renderTargetBright;
    const halo = this.outputComposite && this.useArrivalHalo && this.packedHDR
      && this.renderTargetBright.height >= 128 ? this.arrivalHalo : undefined;
    const levels = halo ? 1 : this.nMips;
    for (let i = 0; i < levels; i += 1) {
      // Only mip0 horizontal and every vertical pass have equal input/output
      // texel spacing. Downsample horizontal passes must retain r184 sampling.
      const horizontal = this.pairedBlur && i === 0 ? this.pairedBlurMaterials[i] : this.separableBlurMaterials[i];
      quad.material = horizontal;
      horizontal.uniforms.colorTexture.value = inputRenderTarget.texture;
      horizontal.uniforms.direction.value = BLUR_X;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      quad.render(renderer);
      const vertical = this.pairedBlur ? this.pairedBlurMaterials[i] : this.separableBlurMaterials[i];
      quad.material = vertical;
      vertical.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      vertical.uniforms.direction.value = BLUR_Y;
      const target = halo ?? this.renderTargetsVertical[i];
      if (halo) halo.setSize(this.renderTargetBright.width,this.renderTargetBright.height);
      renderer.setRenderTarget(target);
      renderer.clear();
      quad.render(renderer);
      inputRenderTarget = target;
    }
    quad.material = this.compositeMaterial;
    if (this.arrivalHalo) {
      this.compositeMaterial.uniforms.useArrivalHalo.value = Boolean(halo);
      this.compositeMaterial.uniforms.blurTexture1.value = (halo ?? this.renderTargetsVertical[0]).texture;
      this.compositeMaterial.uniforms.arrivalHalo.value = halo?.texture ?? null;
      if (halo) this.compositeMaterial.uniforms.arrivalHaloTexel.value.set(1/halo.width,1/halo.height);
    }
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    this.compositeMaterial.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
    renderer.clear();
    quad.render(renderer);
  }

  private renderBloomOnly(renderer: THREE.WebGLRenderer, readBuffer: THREE.WebGLRenderTarget, maskActive: boolean) {
    const quad = (this as unknown as QuadOwner)._fsQuad;
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.getClearColor(this.oldClearColor);
    const oldClearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(this.clearColor, 0);
    if (maskActive) renderer.state.buffers.stencil.setTest(false);
    try {
      this.renderBloomStages(renderer, readBuffer, quad);
    } finally {
      if (maskActive) renderer.state.buffers.stencil.setTest(true);
      renderer.setClearColor(this.oldClearColor, oldClearAlpha);
      renderer.autoClear = oldAutoClear;
    }
  }

  override dispose() {
    super.dispose();
    this.arrivalHalo?.dispose();
    this.ridgeHighPass?.dispose();
    this.pairedBlurMaterials.forEach(material => material.dispose());
    this.finalMaterial.dispose();
  }
}
