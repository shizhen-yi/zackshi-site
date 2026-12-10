import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {PROLOGUE_SKY_LAYER, RidgeHandoffPass} from '../../world/adventure/ridge-handoff-pass';

function fixture({throwOnQuad = false} = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#25353d');
  const sun = new THREE.DirectionalLight();
  const host = new THREE.Group();
  const sky = new THREE.Mesh();
  const stars = new THREE.Points();
  for (const object of [sky, stars]) object.layers.enable(PROLOGUE_SKY_LAYER);
  host.add(stars);
  scene.add(sun, host, sky);
  const camera = new THREE.PerspectiveCamera();
  camera.layers.enable(3);
  const write = new THREE.WebGLRenderTarget(320, 180, {type: THREE.HalfFloatType});
  const read = new THREE.WebGLRenderTarget(320, 180, {type: THREE.HalfFloatType});
  const previousTarget = new THREE.WebGLRenderTarget(64, 64);
  let target: THREE.WebGLRenderTarget | null = previousTarget;
  const renders: Array<{object: THREE.Object3D; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null; mask: number}> = [];
  const renderer = {
    autoClear: false,
    initRenderTarget: () => {},
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render: (object: THREE.Object3D, renderCamera: THREE.Camera) => {
      renders.push({object, camera: renderCamera, target, mask: camera.layers.mask});
      if (throwOnQuad && renders.length === 2) throw new Error('quad render failed');
    },
  } as unknown as THREE.WebGLRenderer;
  const pass = new RidgeHandoffPass(scene, camera);
  pass.addSkySource(sky);
  pass.addSkySource(stars);
  return {pass, scene, camera, write, read, previousTarget, renderer, renders, host, sky, stars};
}

describe('RidgeHandoffPass', () => {
  it('keeps the chip prefix and preserves star exposure during the release fade', () => {
    const f = fixture();
    const uniforms = {
      uFieldGain: {value: .4},
      uMetalReleaseCount: {value: 12},
      uMetalBlast: {value: new THREE.Vector3(1.08, 0, 1)},
      uHandoffGain: {value: 1},
    };
    f.stars.material = new THREE.ShaderMaterial({uniforms});
    f.stars.geometry.setDrawRange(0, 112);
    f.pass.dispose();
    const pass = new RidgeHandoffPass(f.scene, f.camera);
    pass.addSkySource(f.stars);
    const checkSample = () => {
      expect(f.stars.geometry.drawRange.count).toBe(77);
      expect(uniforms.uFieldGain.value).toBe(.4);
      expect(uniforms.uHandoffGain.value * (77 - 12)).toBeCloseTo(100);
    };
    pass.renderWorld(checkSample, 1, true);
    expect(() => pass.renderWorld(() => {
      checkSample();
      throw new Error('release draw failed');
    }, 1, true)).toThrow('release draw failed');
    expect(f.stars.geometry.drawRange.count).toBe(112);
    expect(uniforms.uHandoffGain.value).toBe(1);
    uniforms.uMetalBlast.value.x = 1.36;
    pass.renderWorld(() => expect(f.stars.geometry.drawRange.count).toBe(112), 1, true);
    pass.dispose();
  });

  it('enables only inside the authored handoff interval and eases opacity to zero at the end', () => {
    const {pass} = fixture();
    expect(pass.enabled).toBe(false);
    pass.setReveal(0);
    expect(pass.enabled).toBe(false);
    pass.setReveal(.001);
    expect(pass.enabled).toBe(true);
    pass.setReveal(.14);
    expect(pass.enabled).toBe(true);
    const material = (pass as unknown as {material: THREE.ShaderMaterial}).material;
    expect(material.uniforms.opacity.value).toBeCloseTo(.5);
    pass.setReveal(.21);
    expect(pass.enabled).toBe(true);
    expect(material.uniforms.opacity.value).toBeGreaterThan(0);
    expect(material.uniforms.opacity.value).toBeLessThan(.5);
    pass.setReveal(.28);
    expect(pass.enabled).toBe(false);
    expect(material.uniforms.opacity.value).toBe(0);
    pass.setReveal(.5);
    expect(pass.enabled).toBe(false);
    expect(material.uniforms.opacity.value).toBe(0);
    pass.dispose();
  });

  it('isolates the sky draw from the world lights and restores the renderer state', () => {
    const f = fixture();
    const originalMask = f.camera.layers.mask;
    f.pass.setReveal(.08);
    f.host.position.y = 4;
    f.stars.position.y = 1;
    f.stars.visible = false;
    f.pass.render(f.renderer, f.write, f.read);
    expect(f.renders).toHaveLength(2);
    const skyScene = f.renders[0].object as THREE.Scene;
    expect(skyScene).not.toBe(f.scene);
    expect(skyScene.background).toBe(f.scene.background);
    expect(skyScene.children).toHaveLength(2);
    const [skyView, starView] = skyScene.children as [THREE.Mesh, THREE.Points];
    expect(skyView.geometry).toBe(f.sky.geometry);
    expect(starView.material).toBe(f.stars.material);
    expect(starView.matrix.elements[13]).toBe(5);
    expect(starView.visible).toBe(false);
    expect(f.stars.parent).toBe(f.host);
    expect(f.renders[0].target).toBe(f.write);
    expect(f.renders[0].mask).toBe(1 << PROLOGUE_SKY_LAYER);
    expect(f.renders[1].target).toBe(f.read);
    expect(f.renders[1].object).not.toBe(f.scene);
    expect(f.camera.layers.mask).toBe(originalMask);
    expect(f.renderer.autoClear).toBe(false);
    expect(f.renderer.getRenderTarget()).toBe(f.previousTarget);
    const material = (f.pass as unknown as {material: THREE.ShaderMaterial}).material;
    expect(material.uniforms.starView.value).toBeNull();
    expect(material.uniforms.opacity.value).toBeGreaterThan(0);
    f.pass.dispose(); f.write.dispose(); f.read.dispose(); f.previousTarget.dispose();
  });

  it('restores camera layers, autoClear, target, and temporary HDR texture input when the quad throws', () => {
    const f = fixture({throwOnQuad: true});
    const originalMask = f.camera.layers.mask;
    f.pass.setReveal(.04);
    expect(() => f.pass.render(f.renderer, f.write, f.read)).toThrow('quad render failed');
    expect(f.camera.layers.mask).toBe(originalMask);
    expect(f.renderer.autoClear).toBe(false);
    expect(f.renderer.getRenderTarget()).toBe(f.previousTarget);
    const material = (f.pass as unknown as {material: THREE.ShaderMaterial}).material;
    expect(material.uniforms.starView.value).toBeNull();
    f.pass.dispose(); f.write.dispose(); f.read.dispose(); f.previousTarget.dispose();
  });

  it('does not report a swap because the pass composites into the current read buffer', () => {
    const {pass} = fixture();
    expect(pass.needsSwap).toBe(false);
    pass.dispose();
  });

  it('passes the HDR stars to the fused shaders without writing into the world target', () => {
    const f = fixture();
    const originalMask = f.camera.layers.mask;
    f.pass.setDeferredComposite(true);
    f.pass.setReveal(.14);
    f.pass.render(f.renderer, f.write, f.read);
    expect(f.renders.map(render => render.target)).toEqual([f.write]);
    expect(f.pass.layer.ridgeColor.value).toBe(f.write.texture);
    expect(f.pass.layer.ridgeOpacity.value).toBeCloseTo(.5);
    expect(f.camera.layers.mask).toBe(originalMask);
    expect(f.renderer.getRenderTarget()).toBe(f.previousTarget);
    expect(f.renderer.autoClear).toBe(false);

    f.pass.setReveal(.28);
    expect(f.pass.enabled).toBe(false);
    expect(f.pass.layer.ridgeColor.value).toBeNull();
    expect(f.pass.layer.ridgeOpacity.value).toBe(0);
    f.pass.dispose();
  });

  it('holds the covered world on Auto and resumes its authored blend before full reveal', () => {
    const f=fixture();
    f.pass.setReveal(.03,true);
    expect(f.pass.coversWorld()).toBe(false);
    f.pass.setDeferredComposite(true);
    f.pass.setReveal(.03,true);
    expect(f.pass.coversWorld()).toBe(true);
    f.pass.render(f.renderer,f.write,f.read);
    expect(f.renders).toHaveLength(1);
    expect(f.pass.layer.ridgeOpacity.value).toBe(1);
    f.pass.setReveal(.062,true);
    expect(f.pass.coversWorld()).toBe(false);
    f.pass.render(f.renderer,f.write,f.read);
    expect(f.pass.layer.ridgeOpacity.value).toBeGreaterThan(.92);
    expect(f.pass.layer.ridgeOpacity.value).toBeLessThan(1);
    f.pass.setReveal(.14,true);
    f.pass.render(f.renderer,f.write,f.read);
    expect(f.pass.layer.ridgeOpacity.value).toBeCloseTo(.5);
    f.pass.setReveal(.28,true);
    expect(f.pass.coversWorld()).toBe(false);
    f.pass.dispose();
  });

  it.each([false, true])('restores the world particle range after an overlay draw (throws: %s)', throws => {
    const f = fixture();
    f.stars.geometry.setDrawRange(0, 100);
    const material = new THREE.ShaderMaterial({uniforms: {uFieldGain: {value: .4}}});
    // Share the same material and geometry between the primary and overlay draws.
    f.pass.dispose();
    const pass = new RidgeHandoffPass(f.scene, f.camera);
    f.stars.material = material;
    pass.addSkySource(f.stars);
    pass.setDeferredComposite(true);
    pass.setParticleScale(.5);
    pass.setReveal(.14);

    f.renderer.render = object => {
      const view = object.children[0] as THREE.Points;
      expect(view.geometry).toBe(f.stars.geometry);
      expect(view.geometry.drawRange.count).toBe(50);
      expect(material.uniforms.uFieldGain.value).toBeCloseTo(.8);
      if (throws) throw new Error('overlay render failed');
    };

    const draw = () => pass.render(f.renderer, f.write, f.read);
    if (throws) expect(draw).toThrow('overlay render failed');
    else draw();
    expect(f.stars.geometry.drawRange).toEqual({start: 0, count: 100});
    expect(material.uniforms.uFieldGain.value).toBeCloseTo(.4);
    expect(f.renderer.getRenderTarget()).toBe(f.previousTarget);
    pass.dispose();
    material.dispose();
    f.write.dispose();
    f.read.dispose();
    f.previousTarget.dispose();
  });

  it('uses the old two draws for warm-up and clears the deferred layer when quality changes', () => {
    const f = fixture();
    f.pass.setDeferredComposite(true);
    f.pass.setReveal(.14);
    f.pass.warmImmediateComposite(f.renderer, f.write, f.read);
    expect(f.renders.map(render => render.target)).toEqual([f.write, f.read]);
    expect(f.pass.layer.ridgeColor.value).toBeNull();

    f.pass.render(f.renderer, f.write, f.read);
    expect(f.pass.layer.ridgeColor.value).toBe(f.write.texture);
    f.pass.setDeferredComposite(false);
    expect(f.pass.layer.ridgeColor.value).toBeNull();
    expect(f.pass.layer.ridgeOpacity.value).toBe(0);
    f.pass.render(f.renderer, f.write, f.read);
    expect(f.renders.map(render => render.target)).toEqual([f.write, f.read, f.write, f.write, f.read]);
    f.pass.dispose();
  });

  it('temporarily reduces world particles while the deferred sky dominates the blend', () => {
    const scene = new THREE.Scene();
    const pass = new RidgeHandoffPass(scene, new THREE.PerspectiveCamera());
    const material = new THREE.ShaderMaterial({uniforms: {uFieldGain: {value: 1}}});
    const stars = new THREE.Points(new THREE.BufferGeometry(), material);
    scene.add(stars);
    pass.addSkySource(stars);
    stars.geometry.setDrawRange(0, 100);
    const draw = (count: number) => {
      expect(stars.geometry.drawRange.count).toBe(count);
      expect(material.uniforms.uFieldGain.value * count).toBeCloseTo(100);
    };

    pass.setParticleScale(.5);
    pass.setReveal(.01);
    pass.renderWorld(() => draw(100));
    pass.setDeferredComposite(true);
    expect(() => pass.renderWorld(() => {
      expect(stars.geometry.drawRange.count).toBe(0);
      expect(material.uniforms.uFieldGain.value).toBe(0);
      throw new Error('world draw failed');
    })).toThrow('world draw failed');
    draw(100);
    pass.setReveal(.06);
    pass.renderWorld(() => {
      expect(stars.geometry.drawRange.count).toBe(38);
      expect(material.uniforms.uFieldGain.value).toBeGreaterThan(0);
      expect(material.uniforms.uFieldGain.value).toBeLessThan(100 / 38);
    });
    draw(100);
    pass.setReveal(.27);
    pass.renderWorld(() => draw(100));
    pass.setReveal(.9);
    pass.renderWorld(() => draw(50), .5);
    draw(100);
    pass.setReveal(.01);
    pass.setParticleScale(1);
    pass.renderWorld(() => draw(100));
    pass.dispose();
    stars.geometry.dispose();
    material.dispose();
  });

  it('preserves the previous world frame and releases the separate overlay after arrival', () => {
    const f = fixture();
    f.pass.setDeferredComposite(true);
    f.pass.prepareHistoryOverlay(f.renderer, 320, 180);
    f.pass.setSize(640, 360);
    f.pass.setReveal(.10);
    f.pass.render(f.renderer, f.write, f.read);
    const overlay = f.renders[0].target!;
    expect(overlay).not.toBe(f.write);
    expect(overlay).not.toBe(f.read);
    expect(overlay.depthBuffer).toBe(false);
    expect([overlay.width, overlay.height]).toEqual([320, 180]);
    expect(f.pass.layer.ridgeColor.value).toBe(overlay.texture);

    f.pass.setSize(640, 360);
    expect([overlay.width, overlay.height]).toEqual([640, 360]);
    let released = false;
    overlay.addEventListener('dispose', () => { released = true; });
    f.pass.setReveal(1);
    expect(released).toBe(true);
    expect(f.pass.layer.ridgeColor.value).toBeNull();
    f.pass.setReveal(.10);
    f.pass.render(f.renderer, f.write, f.read);
    expect(f.renders.at(-1)?.target).toBe(f.write);
    f.pass.dispose(); f.write.dispose(); f.read.dispose(); f.previousTarget.dispose();
  });
});
