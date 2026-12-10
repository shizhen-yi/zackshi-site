import * as THREE from 'three';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {TexturePass} from 'three/addons/postprocessing/TexturePass.js';

export type AdventureScenePassOptions = {
  /** Render High directly into Composer's multisampled write buffer. */
  directMsaa?: boolean;
};

export function supportsPackedSceneColor(gl: WebGLRenderingContext | WebGL2RenderingContext, samples: number) {
  if (!('getInternalformatParameter' in gl) || !gl.getExtension('EXT_color_buffer_float')) return false;
  const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES) as Int32Array | null;
  return supported?.includes(samples) ?? false;
}

/**
 * Multisample geometry once. Bloom operates on the resolved HDR image and does
 * not need to write or resolve four samples again for its fullscreen blend.
 * Auto/Low retain the direct RenderPass path, with no extra color copy.
 */
export class AdventureScenePass extends RenderPass {
  private target: THREE.WebGLRenderTarget | undefined;
  private copy = new TexturePass();
  private width = 1;
  private height = 1;
  private samples = 0;
  private packed = false;
  private directMsaa: boolean;

  constructor(scene: THREE.Scene, camera: THREE.Camera, private readonly allowPackedHDR = false, options: AdventureScenePassOptions = {}) {
    super(scene, camera);
    this.directMsaa = options.directMsaa === true;
    this.needsSwap = this.directMsaa && this.samples > 0;
  }

  setSamples(samples: number) {
    if (this.samples === samples) return;
    this.samples = samples;
    this.target?.dispose();
    this.target = undefined;
    this.copy.map = undefined;
    this.needsSwap = this.directMsaa && this.samples > 0;
  }

  setDirectMsaa(enabled: boolean) {
    this.directMsaa = enabled;
    this.needsSwap = this.directMsaa && this.samples > 0;
  }

  override setSize(width: number, height: number) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.target?.setSize(this.width, this.height);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean) {
    if (this.directMsaa && this.samples && !this.renderToScreen) {
      // The caller must configure this Composer buffer with the same sample
      // count before rendering. Keeping the target owned by EffectComposer is
      // what lets the next pass swap to a single-sample destination.
      // RenderPass writes to its third argument (`readBuffer` in the
      // EffectComposer convention). Pass our Composer write buffer there so
      // the following direct bloom pass can swap roles exactly once.
      this.packed = writeBuffer.texture.type === THREE.UnsignedInt101111Type;
      super.render(renderer, readBuffer, writeBuffer, deltaTime, maskActive);
      return;
    }
    if (!this.samples || this.renderToScreen) {
      this.packed = !this.renderToScreen && readBuffer.texture.type === THREE.UnsignedInt101111Type;
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      return;
    }
    if (!this.target) {
      const gl = this.allowPackedHDR ? renderer.getContext() : undefined;
      // RGB HDR is sufficient for our opaque world, but packed-format MSAA
      // support varies. Keep RGBA16F unless this exact sample count is valid.
      this.packed = !!gl && supportsPackedSceneColor(gl, this.samples);
      this.target = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: this.packed ? THREE.UnsignedInt101111Type : THREE.HalfFloatType,
        format: this.packed ? THREE.RGBFormat : THREE.RGBAFormat,
        samples: this.samples,
        depthBuffer: true,
        // The scene needs depth testing, but none of the following passes
        // sample depth. Keep it in the multisample buffer; resolve color only.
        resolveDepthBuffer: false,
        resolveStencilBuffer: false,
      });
      this.target.texture.name = 'Adventure.SceneHDR.MSAA';
      this.copy.map = this.target.texture;
    }
    super.render(renderer, writeBuffer, this.target, deltaTime, maskActive);
    this.copy.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }

  snapshot() {
    return {sceneSamples: this.samples, postSamples: 0, sceneDepthResolve: false, colorFormat: this.packed ? 'R11G11B10F' : 'RGBA16F', width: this.width, height: this.height, allocated: !!this.target, directMsaa: this.directMsaa, needsSwap: this.needsSwap};
  }

  override dispose() {
    this.target?.dispose();
    this.target = undefined;
    this.copy.dispose();
  }
}
