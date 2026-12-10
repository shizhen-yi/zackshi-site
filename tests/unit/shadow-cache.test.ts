import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {createStaticShadowCache} from '../../world/adventure/shadow-cache';

function fixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), sun = new THREE.DirectionalLight();
  sun.shadow.mapSize.set(1024, 1024);
  sun.castShadow=true;
  const arch = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  arch.castShadow = true;
  const actor = new THREE.Group(); actor.userData.dynamicShadow = true;
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); body.castShadow = true;
  actor.add(body); scene.add(sun, arch, actor);
  let target: THREE.WebGLRenderTarget | null = null;
  let duringRender: (() => void) | undefined;
  const renderedCasters: THREE.Object3D[][] = [];
  const submit = vi.fn<THREE.WebGLRenderer['renderBufferDirect']>();
  const renderer = {
    render: vi.fn(() => {
      if (!sun.shadow.map) sun.shadow.map = new THREE.WebGLRenderTarget(sun.shadow.mapSize.x, sun.shadow.mapSize.y, {
        depthTexture: new THREE.DepthTexture(sun.shadow.mapSize.x, sun.shadow.mapSize.y),
      });
      duringRender?.();
      const casters: THREE.Object3D[] = [];
      scene.traverse(o => {if (o instanceof THREE.Mesh && o.castShadow && o !== scene.children[0]) casters.push(o);});
      renderedCasters.push(casters);
    }),
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: vi.fn((next: THREE.WebGLRenderTarget | null) => {target = next;}),
    initRenderTarget: vi.fn(),
    copyTextureToTexture: vi.fn(),
    renderBufferDirect: submit as THREE.WebGLRenderer['renderBufferDirect'],
  };
  const cache = createStaticShadowCache(renderer, scene, sun);
  const marker = scene.children[0] as THREE.Mesh;
  const restorePass = () => {
    renderer.setRenderTarget(sun.shadow.map as THREE.WebGLRenderTarget);
    marker.onBeforeShadow(renderer as unknown as THREE.WebGLRenderer, scene, camera, sun.shadow.camera, marker.geometry, marker.material as THREE.Material, new THREE.Group());
  };
  return {scene,camera,sun,arch,actor,body,renderer,cache,marker,restorePass,renderedCasters,submit,setDuringRender:(fn:()=>void)=>{duringRender=fn;}};
}

describe('static directional shadow depth cache', () => {
  it('keeps the restore callback and skips only the empty marker submission', () => {
    const f=fixture();
    f.cache.prepare(f.camera,true);
    f.restorePass();
    const draw=(mesh:THREE.Mesh)=>f.renderer.renderBufferDirect(
      f.camera,f.scene,mesh.geometry,mesh.material as THREE.Material,mesh,{start:0,count:0},
    );
    draw(f.marker);
    draw(f.body);
    expect(f.renderer.copyTextureToTexture).toHaveBeenCalledTimes(2);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.submit.mock.calls[0][4]).toBe(f.body);
    f.cache.dispose();
    expect(f.renderer.renderBufferDirect).toBe(f.submit);
  });

  it('bakes static casters only, restores the bound target after copies, and keeps animated casters live', () => {
    const f = fixture();
    const target = new THREE.WebGLRenderTarget(4,4);
    f.renderer.setRenderTarget(target);
    f.cache.prepare(f.camera,true);
    expect(f.renderedCasters).toEqual([[f.arch]]);
    expect(f.renderer.getRenderTarget()).toBe(target);
    expect(f.arch.castShadow).toBe(false);
    expect(f.body.castShadow).toBe(true);
    expect(f.sun.castShadow).toBe(true);
    f.restorePass();
    expect(f.renderer.getRenderTarget()).toBe(f.sun.shadow.map);
    expect(f.renderer.copyTextureToTexture).toHaveBeenCalledTimes(2);
    const [bakeFrom,bakeTo] = f.renderer.copyTextureToTexture.mock.calls[0] as unknown as [THREE.Texture,THREE.Texture];
    const [restoreFrom,restoreTo] = f.renderer.copyTextureToTexture.mock.calls[1] as unknown as [THREE.Texture,THREE.Texture];
    expect(bakeFrom).toBe(restoreTo); expect(bakeTo).toBe(restoreFrom);
    f.cache.prepare(f.camera,true);
    expect(f.renderer.render).toHaveBeenCalledTimes(1);
    expect(f.cache.snapshot()).toMatchObject({active:true,failed:false,bakes:1,restores:1,staticCasters:1,dynamicCasters:1});
  });

  it('filters only tiny preparation color submissions and keeps shadow-map submissions', () => {
    const f = fixture();
    const preparation = new THREE.WebGLRenderTarget(1, 1);
    f.renderer.setRenderTarget(preparation);
    const color = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    f.setDuringRender(() => {
      f.renderer.renderBufferDirect!(f.camera, f.scene, color.geometry, color.material, color, {start:0,count:0});
      expect(f.sun.shadow.map).toBeInstanceOf(THREE.WebGLRenderTarget);
      f.renderer.setRenderTarget(f.sun.shadow.map as THREE.WebGLRenderTarget);
      f.renderer.renderBufferDirect!(f.camera, f.scene, color.geometry, color.material, color, {start:0,count:0});
    });
    f.cache.prepare(f.camera, true);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.cache.snapshot()).toMatchObject({bakeColorDrawsSkipped:1});
    expect(f.camera.layers.mask).toBe(1);
  });

  it('restores normal shadows on title/prologue and rebakes after quality reallocates the light map', () => {
    const f=fixture(); f.cache.prepare(f.camera,true); f.cache.prepare(f.camera,false);
    expect(f.arch.castShadow).toBe(true); expect(f.body.castShadow).toBe(true);
    expect(f.cache.snapshot()).toMatchObject({active:false,cacheDepth:true,bakes:1});
    f.cache.prepare(f.camera,true);
    expect(f.renderer.render).toHaveBeenCalledTimes(1);
    expect(f.arch.castShadow).toBe(false); expect(f.body.castShadow).toBe(true);
    const copies=f.renderer.copyTextureToTexture.mock.calls.length; f.restorePass();
    expect(f.renderer.copyTextureToTexture).toHaveBeenCalledTimes(copies + 1);
    f.sun.shadow.mapSize.set(2048,2048); f.sun.shadow.map=null;
    f.cache.prepare(f.camera,true);
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    expect(f.cache.snapshot().bakes).toBe(2);
    expect(f.sun.shadow.map!.width).toBe(2048);
    expect(f.renderedCasters[1]).toEqual([f.arch]);
  });

  it('restores the previous target scissor and forces a full restore after disable', () => {
    const f=fixture(); f.cache.prepare(f.camera,true);
    const map=f.sun.shadow.map!;
    map.scissor.set(7,8,90,91); map.scissorTest=true;
    f.cache.prepare(f.camera,true);
    expect(map.scissorTest).toBe(true);
    f.cache.prepare(f.camera,false);
    expect(map.scissorTest).toBe(true);
    expect(map.scissor.x).toBe(7); expect(map.scissor.y).toBe(8);
    expect(map.scissor.width).toBe(90); expect(map.scissor.height).toBe(91);
    f.cache.prepare(f.camera,true);
    expect(map.scissor.x).toBe(0); expect(map.scissor.y).toBe(0);
    expect(map.scissor.width).toBe(map.width); expect(map.scissor.height).toBe(map.height);
  });

  it('rebakes when the directional shadow camera mapping changes', () => {
    const f=fixture(); f.cache.prepare(f.camera,true);
    f.sun.target.position.x += 3;
    f.cache.prepare(f.camera,true);
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    expect(f.cache.snapshot()).toMatchObject({active:true,bakes:2,sourceMatch:true});
  });

  it('uses a declared dynamic-root envelope without trusting a skinned pose box', () => {
    const f=fixture();
    f.actor.userData.shadowEnvelope={min:[-1,0,-1],max:[1,3,1]};
    f.cache.prepare(f.camera,true); f.cache.prepare(f.camera,true);
    expect(f.sun.shadow.map?.scissorTest).toBe(true);
    expect(f.cache.snapshot()).toMatchObject({active:true,failed:false,dynamicCasters:1});
  });

  it('submits the current and previous footprint as an unscaled r184 depth blit', () => {
    const f=fixture();
    f.cache.prepare(f.camera,true);
    f.cache.prepare(f.camera,true);
    f.cache.prepare(f.camera,true);
    const before=f.sun.shadow.map!.scissor.clone();
    f.actor.position.x+=1.75;
    f.cache.prepare(f.camera,true);
    const scissor=f.sun.shadow.map!.scissor;
    expect(scissor.x).toBeLessThanOrEqual(before.x);
    expect(scissor.x+scissor.width).toBeGreaterThanOrEqual(before.x+before.width);
    expect(scissor.width).toBeLessThan(f.sun.shadow.map!.width);
    f.restorePass();
    const calls=f.renderer.copyTextureToTexture.mock.calls as unknown as [THREE.Texture,THREE.Texture,THREE.Box2?,THREE.Vector2?][];
    const [, , region, destination]=calls.at(-1)!;
    expect(region?.min.toArray()).toEqual([scissor.x,scissor.y]);
    expect(region?.max.clone().sub(region.min).toArray()).toEqual([scissor.x+scissor.width,scissor.y+scissor.height]);
    expect(destination?.toArray()).toEqual([scissor.x,scissor.y]);
  });

  it('rebakes when the shadow map object is replaced even if its dimensions are unchanged', () => {
    const f=fixture(); f.cache.prepare(f.camera,true);
    const replacement=new THREE.WebGLRenderTarget(1024,1024,{depthTexture:new THREE.DepthTexture(1024,1024)});
    f.sun.shadow.map=replacement;
    f.cache.prepare(f.camera,true);
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    expect(f.cache.snapshot()).toMatchObject({active:true,bakes:2,sourceMatch:true});
  });

  it('falls back to full caster submission on initialization or restoration failure', () => {
    const f=fixture(); f.renderer.copyTextureToTexture.mockImplementationOnce(()=>{throw new Error('copy');});
    f.cache.prepare(f.camera,true);
    expect(f.cache.snapshot()).toMatchObject({active:false,failed:true});
    expect(f.arch.castShadow).toBe(true); expect(f.body.castShadow).toBe(true);
    f.cache.prepare(f.camera,true); expect(f.renderer.render).toHaveBeenCalledTimes(1);
    const g=fixture(); g.cache.prepare(g.camera,true);
    g.renderer.copyTextureToTexture.mockImplementationOnce(()=>{throw new Error('copy');});
    g.restorePass();
    expect(g.cache.snapshot()).toMatchObject({active:false,failed:true});
    expect(g.arch.castShadow).toBe(true); expect(g.body.castShadow).toBe(true);
    expect(g.renderer.getRenderTarget()).toBe(g.sun.shadow.map);
  });

  it('classifies skinned meshes as dynamic even without a tag and cleans up idempotently', () => {
    const f=fixture();
    const skin=new THREE.SkinnedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()); skin.castShadow=true; f.scene.add(skin);
    f.cache.prepare(f.camera,true);
    expect(skin.castShadow).toBe(true); expect(f.renderedCasters[0]).not.toContain(skin);
    f.cache.prepare(f.camera,true);
    expect(f.sun.shadow.map?.scissorTest).toBe(true);
    expect(f.sun.shadow.map?.scissor.width).toBe(f.sun.shadow.map?.width);
    expect(f.sun.shadow.map?.scissor.height).toBe(f.sun.shadow.map?.height);
    f.cache.dispose(); f.cache.dispose();
    expect(f.arch.castShadow).toBe(true); expect(f.scene.children).not.toContain(f.marker);
    f.cache.prepare(f.camera,true); expect(f.renderer.render).toHaveBeenCalledTimes(1);
  });
});
