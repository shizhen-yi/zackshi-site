import {ArrivalPointVisibility} from './arrival-point-visibility';
import * as THREE from 'three';
import {FullScreenQuad, Pass} from 'three/addons/postprocessing/Pass.js';
import {RELEASE_TIMING} from './intro-timeline';

/** The sky and the original name particles also stay visible on the normal world layer. */
export const PROLOGUE_SKY_LAYER = 1;
export const RIDGE_HANDOFF_REVEAL_END = .28;

export type RidgeLayer = {
  ridgeColor: {value: THREE.Texture | null};
  ridgeOpacity: {value: number};
};

export function withRidgeLayer(fragment: string, sample: string, color: string) {
  return fragment.replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;
    uniform sampler2D ridgeColor;
    uniform float ridgeOpacity;`)
    .replace(sample, `${sample}
      if (ridgeOpacity > 0.0) ${color} = mix(${color}, texture2D(ridgeColor, vUv).rgb, ridgeOpacity);`);
}

export class RidgeHandoffPass extends Pass {
  readonly layer: RidgeLayer = {ridgeColor: {value: null}, ridgeOpacity: {value: 0}};
  private deferred = false;
  private particleScale = 1;
  private overlapBudget = false;
  private historyOverlay: THREE.WebGLRenderTarget | undefined;
  private readonly skyScene = new THREE.Scene();
  private readonly skySources: Array<{source: THREE.Mesh | THREE.Points; view: THREE.Mesh | THREE.Points}> = [];
  private material = new THREE.ShaderMaterial({
    uniforms: {starView: {value: null as THREE.Texture | null}, opacity: {value: 1}},
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D starView;
      uniform float opacity;
      void main() {
        gl_FragColor = vec4(texture2D(starView, vUv).rgb, opacity);
      }`,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  private quad = new FullScreenQuad(this.material);

  constructor(private scene: THREE.Scene, private camera: THREE.Camera) {
    super();
    this.enabled = false;
    this.needsSwap = false;
  }

  addSkySource(source: THREE.Mesh | THREE.Points) {
    const view = source.clone(false);
    view.matrixAutoUpdate = false;
    this.skySources.push({source, view});
    this.skyScene.add(view);
  }

  setDeferredComposite(deferred: boolean) {
    this.deferred = deferred;
    this.clearLayer();
  }

  setParticleScale(scale: number) {
    this.particleScale = THREE.MathUtils.clamp(scale, .25, 1);
  }

  setOverlapBudget(enabled: boolean) {
    this.overlapBudget = enabled;
  }

  renderWorld(draw: () => void, canopyScale = 1, sampleRelease = false) {
    // While the separate sky covers the terrain, submit the land and its
    // shadows without drawing a second field of stars underneath that sky.
    const worldWeight = 1 - this.material.uniforms.opacity.value;
    const overlapsSky = this.deferred && this.enabled && this.particleScale < 1;
    const exposure = overlapsSky ? THREE.MathUtils.smootherstep(worldWeight, .018, .13) : 1;
    const scale = overlapsSky
      ? THREE.MathUtils.lerp(.38, 1, THREE.MathUtils.smoothstep(worldWeight, .06, .62))
      : canopyScale;
    // Use fewer samples from the field underneath the still-bright sky.
    const overlap = overlapsSky && this.overlapBudget
      ? THREE.MathUtils.lerp(.46, 1, THREE.MathUtils.smoothstep(worldWeight, .12, .86)) : 1;
    const restore = this.reduceParticles(exposure === 0 ? 0 : scale * overlap, exposure, sampleRelease);
    try {
      this.drawVisiblePoints('source',draw);
    } finally {
      restore?.();
    }
  }

  /** The previous world buffer must survive the sky overlay during frame reprojection. */
  prepareHistoryOverlay(renderer: THREE.WebGLRenderer, width: number, height: number) {
    if (!this.historyOverlay) {
      this.historyOverlay = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      });
      this.historyOverlay.texture.name = 'Arrival sky overlay';
    }
    this.historyOverlay.setSize(width, height);
    renderer.initRenderTarget(this.historyOverlay);
  }

  releaseHistoryOverlay() {
    this.clearLayer();
    this.historyOverlay?.dispose();
    this.historyOverlay = undefined;
  }

  override setSize(width: number, height: number) {
    // Before reveal, the caller has reserved the next scene size.
    if (this.enabled) this.historyOverlay?.setSize(width, height);
  }

  private pointVisibility?: ArrivalPointVisibility;
  preparePointVisibility() {
    const points=this.skySources.find(({source})=>source instanceof THREE.Points)?.source;
    const targets=points?.geometry.getAttribute('aTerrain');
    if(!this.pointVisibility && targets instanceof THREE.BufferAttribute && points?.geometry.getAttribute('aSeed')){
      this.pointVisibility=new ArrivalPointVisibility(points.geometry,targets);
    }
  }

  private drawVisiblePoints(layer:'source'|'view',draw:()=>void) {
    const points=this.skySources.find(({source})=>source instanceof THREE.Points)?.[layer];
    if(this.pointVisibility && points instanceof THREE.Points)this.pointVisibility.draw(points,this.camera,draw);
    else draw();
  }

  private clearLayer() {
    this.layer.ridgeColor.value = null;
    this.layer.ridgeOpacity.value = 0;
  }

  worldContribution() {
    return this.enabled&&this.deferred ? 1-this.material.uniforms.opacity.value : 1;
  }

  coversWorld() {
    return this.deferred && this.enabled && this.material.uniforms.opacity.value === 1;
  }

  setReveal(reveal: number, holdCoveredWorld = false) {
    // Keep the star contour over the first visible stone arch as the ridge catches light.
    const end = RIDGE_HANDOFF_REVEAL_END;
    this.enabled = reveal > 0 && reveal < end;
    const worldWeight = THREE.MathUtils.smootherstep(reveal, 0, end);
    // Ease out of the star-only frame while the authored ground weight is
    // still small. Beyond this overlap use the authored blend exactly.
    const revealWeight = holdCoveredWorld && this.deferred
      ? THREE.MathUtils.smootherstep(worldWeight, .018, .12)
      : 1;
    this.material.uniforms.opacity.value = 1 - worldWeight * revealWeight;
    if (!this.enabled) this.clearLayer();
    if (reveal >= 1 && this.historyOverlay) this.releaseHistoryOverlay();
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.renderLayer(renderer, this.historyOverlay ?? writeBuffer, readBuffer, this.deferred);
  }

  warmImmediateComposite(renderer: THREE.WebGLRenderer, stars: THREE.WebGLRenderTarget, world: THREE.WebGLRenderTarget) {
    this.renderLayer(renderer, stars, world, false);
  }

  private renderLayer(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, defer: boolean) {
    // Opaque terrain must already have depth when visible. Carry the still-moving
    // stars across its silhouette in linear HDR before bloom and tone mapping.
    const previousTarget = renderer.getRenderTarget();
    const previousLayers = this.camera.layers.mask;
    const autoClear = renderer.autoClear;
    if (defer) this.clearLayer();
    try {
      this.camera.layers.set(PROLOGUE_SKY_LAYER);
      renderer.autoClear = true;
      renderer.setRenderTarget(writeBuffer);
      // The sky-only pass must have its own Three render state. Rendering
      // the same Scene on the sky layer clears its light counts, and the
      // next shadow pass can then synchronously compile alternate programs.
      this.skyScene.background = this.scene.background;
      this.skyScene.fog = this.scene.fog;
      for (const {source, view} of this.skySources) {
        source.updateWorldMatrix(true, false);
        view.matrix.copy(source.matrixWorld);
        view.matrixWorldNeedsUpdate = true;
        view.visible = source.visible;
      }
      const opacity = this.material.uniforms.opacity.value;
      const budget = defer && this.overlapBudget;
      const exposure = budget ? THREE.MathUtils.smoothstep(opacity, .004, .055) : 1;
      const scale = budget
        ? this.particleScale * THREE.MathUtils.lerp(.28, 1, THREE.MathUtils.smoothstep(opacity, .10, .82))
        : this.particleScale;
      const restore = defer ? this.reduceParticles(exposure === 0 ? 0 : scale, exposure) : undefined;
      try {
        this.drawVisiblePoints('view',()=>renderer.render(this.skyScene, this.camera));
      } finally {
        restore?.();
      }
      if (defer) {
        // Both bloom extraction and final output consume these RGB values.
        // Leave the already resolved world buffer untouched.
        this.layer.ridgeColor.value = writeBuffer.texture;
        this.layer.ridgeOpacity.value = this.material.uniforms.opacity.value;
        return;
      }
      renderer.autoClear = false;
      renderer.setRenderTarget(readBuffer);
      this.material.uniforms.starView.value = writeBuffer.texture;
      this.quad.render(renderer);
    } finally {
      this.material.uniforms.starView.value = null;
      this.camera.layers.mask = previousLayers;
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  private reduceParticles(scale: number, exposure = 1, sampleRelease = false) {
    if (scale === 1 && exposure === 1 && !sampleRelease) return;
    const points = this.skySources.find(({view}) => view instanceof THREE.Points)?.view;
    if (!(points instanceof THREE.Points) || !(points.material instanceof THREE.ShaderMaterial)) return;
    const {geometry, material} = points;
    const {uFieldGain:gain,uMetalBlast:blast,uMetalReleaseCount:chips,uHandoffGain:handoffGain} = material.uniforms;
    const {start, count} = geometry.drawRange;
    if (!gain || !Number.isFinite(count) || count < 2) return;
    const originalGain = gain.value;
    const normalBudget = scale === 0 ? 0 : Math.max(1, Math.round(count * scale));
    let budget = normalBudget;
    const originalHandoffGain = handoffGain?.value;
    if (sampleRelease && blast?.value.z === 1 && chips?.value > 0 && handoffGain) {
      const age = blast.value.x;
      const {handoffStart,handoffEnd} = RELEASE_TIMING;
      if (age > handoffStart && age < handoffEnd && normalBudget > chips.value) {
        // Keep every hot chip. The new, faint star field can start with
        // fewer deterministic samples and reach full density as it brightens.
        const fullStars = normalBudget - chips.value;
        const fade = THREE.MathUtils.smoothstep(age,handoffStart,handoffEnd);
        const stars = Math.max(1,Math.round(fullStars * THREE.MathUtils.lerp(.30,1,fade)));
        budget = chips.value + stars;
        handoffGain.value = fullStars / stars;
      }
    }
    if (budget === count && exposure === 1) return;
    // The same deterministic particle prefix represents the field in each
    // exposure. Compensate its light before restoring the shared draw state.
    geometry.setDrawRange(start, budget);
    gain.value = normalBudget === 0 ? 0 : originalGain * (count / normalBudget) * exposure;
    return () => {
      geometry.setDrawRange(start, count);
      gain.value = originalGain;
      if (handoffGain) handoffGain.value = originalHandoffGain;
    };
  }

  override dispose() {
    this.releaseHistoryOverlay();
    this.pointVisibility?.dispose();
    this.skyScene.clear();
    this.skySources.length = 0;
    this.material.dispose();
    this.quad.dispose();
  }
}
