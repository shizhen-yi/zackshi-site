import * as THREE from 'three';

type Renderer = Pick<THREE.WebGLRenderer, 'render' | 'getRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel' | 'setRenderTarget' | 'initRenderTarget' | 'copyTextureToTexture'>
  & Partial<Pick<THREE.WebGLRenderer, 'renderBufferDirect'>>;
type Caster = {object: THREE.Object3D; castShadow: boolean; dynamic: boolean};

/**
 * Keep the exact same directional PCF map and shader. A cached depth image
 * seeds the map after Three clears it; animated casters then depth-test into
 * that image. This avoids splitting the sun into lights (which changes shadow
 * darkness), adding fragment samplers, or freezing the character's shadow.
 *
 * The marker relies on r184's documented Object3D.onBeforeShadow callback:
 * shadow traversal is scene-child order, after clear, before each caster.
 * It has zero vertices, so it contributes no pixels to either render pass.
 */
export function createStaticShadowCache(renderer: Renderer, scene: THREE.Scene, sun: THREE.DirectionalLight, skipEmptyMarker = true, skipTinyColorPass = true) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false});
  const marker = new THREE.Mesh(geometry, material);
  marker.name = 'StaticShadowDepthRestore';
  marker.castShadow = true;
  marker.frustumCulled = false;
  scene.add(marker);
  scene.children.splice(scene.children.indexOf(marker), 1);
  scene.children.unshift(marker);
  let baking = false;
  let bakeColorTarget: THREE.RenderTarget | null = null;
  let bakeColorDrawsSkipped = 0;
  // The restore marker has already run its onBeforeShadow callback here.
  // During a scratch bake Three submits the shadow map and then the view.
  // The scratch color is discarded. Keep draws to the actual shadow target.
  const submit = renderer.renderBufferDirect;
  const filterSubmission: Renderer['renderBufferDirect'] = (skipEmptyMarker || skipTinyColorPass) && submit ? (...args) => {
    if (skipEmptyMarker && args[4] === marker) return;
    if (bakeColorTarget && renderer.getRenderTarget() === bakeColorTarget) {
      bakeColorDrawsSkipped++;
      return;
    }
    submit.apply(renderer, args);
  } : undefined;
  if (filterSubmission) renderer.renderBufferDirect = filterSubmission;

  let cache: THREE.WebGLRenderTarget | undefined;
  let source: THREE.RenderTarget | null = null;
  let casters: Caster[] = [];
  let active = false, failed = false, disposed = false;
  let bakes = 0, restores = 0, visits = 0;
  let matchingCamera = false;
  const bounds = new Map<THREE.Object3D, THREE.Box3>();
  const textureMatrix = new THREE.Matrix4(), bakedMapping = new THREE.Matrix4();
  const projected = new THREE.Box3(), current = new THREE.Box2(), previous = new THREE.Box2(), dirty = new THREE.Box2();
  const copyRegion = new THREE.Box2();
  const savedScissor = new THREE.Vector4();
  let scissored: THREE.RenderTarget | null = null, savedScissorTest = false, partialAllowed = true;
  let restorePixels = 0, restoreRects = 0;
  function restoreScissor() {
    if (!scissored) return;
    scissored.scissor.copy(savedScissor);
    scissored.scissorTest = savedScissorTest;
    scissored = null;
  }

  function rememberBounds(object: THREE.Object3D) {
    for (let node: THREE.Object3D | null = object; node; node = node.parent) {
      const envelope = node.userData.shadowEnvelope;
      if (!envelope) continue;
      if (!bounds.has(node)) {
        const box = new THREE.Box3(new THREE.Vector3().fromArray(envelope.min), new THREE.Vector3().fromArray(envelope.max));
        if (box.isEmpty() || !box.min.toArray().every(Number.isFinite) || !box.max.toArray().every(Number.isFinite)) partialAllowed = false;
        else bounds.set(node, box);
      }
      return;
    }
    // Geometry bounds are exact for the solid turning pages and beacon rings.
    // An unbounded skin, morph or instance gets the full depth image.
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh || object instanceof THREE.InstancedMesh || object.morphTargetInfluences?.length) {
      partialAllowed = false;
      return;
    }
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) partialAllowed = false;
    else bounds.set(object, geometry.boundingBox);
  }

  function setRestoreRegion(map: THREE.RenderTarget) {
    const {width,height} = map;
    current.makeEmpty();
    for (const [node,box] of bounds) {
      if(!node.visible)continue;
      node.updateWorldMatrix(true,false);
      textureMatrix.multiplyMatrices(sun.shadow.matrix,node.matrixWorld);
      projected.copy(box).applyMatrix4(textureMatrix);
      current.min.x=Math.min(current.min.x,projected.min.x);
      current.min.y=Math.min(current.min.y,projected.min.y);
      current.max.x=Math.max(current.max.x,projected.max.x);
      current.max.y=Math.max(current.max.y,projected.max.y);
    }
    // Transform each caster individually before union, and keep a raster
    // margin. The previous footprint must be restored when a caster moves.
    current.min.set(THREE.MathUtils.clamp(Math.floor(current.min.x*width)-3,0,width),THREE.MathUtils.clamp(Math.floor(current.min.y*height)-3,0,height));
    current.max.set(THREE.MathUtils.clamp(Math.ceil(current.max.x*width)+3,0,width),THREE.MathUtils.clamp(Math.ceil(current.max.y*height)+3,0,height));
    if (partialAllowed && scissored === map) dirty.copy(current).union(previous);
    else { dirty.min.set(0,0); dirty.max.set(width,height); }
    previous.copy(current);

    if (scissored !== map) {
      restoreScissor();
      savedScissor.copy(map.scissor);
      savedScissorTest=map.scissorTest;
      scissored=map;
    }
    const w=Math.max(0,dirty.max.x-dirty.min.x), h=Math.max(0,dirty.max.y-dirty.min.y);
    map.scissor.set(dirty.min.x,dirty.min.y,w,h);
    map.scissorTest=true;
    restorePixels+=w*h;
    restoreRects++;
  }

  function restoreCasters() {
    for (const caster of casters) caster.object.castShadow = caster.castShadow;
  }

  function releaseCache() {
    cache?.dispose();
    cache = undefined;
    source = null;
  }

  function disable() {
    active = false;
    restoreScissor();
    previous.makeEmpty();
    restoreCasters();
  }

  function suppressStaticCasters() {
    for (const caster of casters) if (!caster.dynamic) caster.object.castShadow = false;
  }

  function copyDepth(from: THREE.DepthTexture, to: THREE.DepthTexture, region?: THREE.Box2) {
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    try {
      if (region && THREE.REVISION === '184') {
        // r184 passes the region's width and height as absolute blit
        // endpoints for a depth texture. Encode the intended endpoints
        // here so source and destination cover the same scissor rectangle.
        copyRegion.min.copy(region.min);
        copyRegion.max.copy(region.max).add(region.min);
        renderer.copyTextureToTexture(from, to, copyRegion, region.min);
      } else {
        renderer.copyTextureToTexture(from, to);
      }
    } finally {
      // r184 copyTextureToTexture unbinds READ/DRAW_FRAMEBUFFER. Merely
      // returning from onBeforeShadow would send subsequent draws elsewhere.
      renderer.setRenderTarget(target, face, level);
    }
  }

  marker.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
    visits += 1;
    matchingCamera = shadowCamera === sun.shadow.camera;
    if (!active || baking || failed || !cache?.depthTexture || shadowCamera !== sun.shadow.camera) return;
    const map = sun.shadow.map;
    if (map !== source || !map?.depthTexture) return;
    const region = scissored === map ? dirty : undefined;
    if (region && (region.min.x >= region.max.x || region.min.y >= region.max.y)) return;
    try {
      copyDepth(cache.depthTexture, map.depthTexture, region);
      restores += 1;
    } catch {
      // Restore full caster submission in the same traversal if copying fails.
      failed = true;
      disable();
    }
  };

  function prepare(camera: THREE.Camera, enabled: boolean) {
    if (disposed) return;
    if (!enabled || failed) {
      if (active) disable();
      return;
    }
    const size = sun.shadow.mapSize, map = sun.shadow.map;
    sun.updateWorldMatrix(true,false);
    sun.target.updateWorldMatrix(true,false);
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.updateMatrices(sun);
    if (cache && map && source === map && cache.width === size.x && cache.height === size.y && bakedMapping.equals(sun.shadow.matrix)) {
      if (!active) suppressStaticCasters();
      active = true;
      setRestoreRegion(map);
      return;
    }
    disable();
    releaseCache();
    bounds.clear();
    partialAllowed = true;
    casters = [];
    scene.traverse(object => {
      // Lights also expose castShadow. Disabling the sun here would turn off
      // the entire shadow traversal, including the depth-restore callback.
      if (object === marker || !object.castShadow || !(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points)) return;
      let dynamic = (object as THREE.SkinnedMesh).isSkinnedMesh === true;
      for (let node: THREE.Object3D | null = object; node && !dynamic; node = node.parent) {
        dynamic = node.userData.dynamicShadow === true;
      }
      casters.push({object, castShadow: object.castShadow, dynamic});
      if (dynamic) rememberBounds(object);
    });
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    const oldAutoUpdate = sun.shadow.autoUpdate;
    baking = true;
    try {
      for (const caster of casters) caster.object.castShadow = !caster.dynamic;
      sun.shadow.autoUpdate = true;
      sun.shadow.needsUpdate = true;
      // An initialization render uses Three's own depth materials, skinning,
      // side rules and shadow camera. No duplicate hand-written depth shader.
      // Keep the view camera and all shadow layers intact. When the caller has
      // a tiny preparation target bound, the renderBufferDirect wrapper above
      // drops only the ordinary color submissions after the shadow pass.
      bakeColorTarget = skipTinyColorPass && target?.width === 1 && target.height === 1 ? target : null;
      try {
        renderer.render(scene, camera);
      } finally {
        bakeColorTarget = null;
      }
      const map = sun.shadow.map;
      if (!map?.depthTexture) throw new Error('Directional depth map unavailable');
      cache = new THREE.WebGLRenderTarget(map.width, map.height, {
        depthTexture: new THREE.DepthTexture(map.width, map.height, map.depthTexture.type),
        generateMipmaps: false,
      });
      cache.depthTexture!.format = map.depthTexture.format;
      renderer.initRenderTarget(cache);
      copyDepth(map.depthTexture, cache.depthTexture!);
      source = map;
      bakedMapping.copy(sun.shadow.matrix);
      bakes += 1;
      active = true;
    } catch {
      failed = true;
      releaseCache();
    } finally {
      baking = false;
      sun.shadow.autoUpdate = oldAutoUpdate;
      restoreCasters();
      if (active) suppressStaticCasters();
      renderer.setRenderTarget(target, face, level);
    }
  }

  return {
    prepare,
    registerDynamic:rememberBounds,
    snapshot: () => ({active, failed, bakes, restores, visits, matchingCamera, baking, cacheDepth: !!cache?.depthTexture, sunAuto: sun.shadow.autoUpdate, markerVisible: marker.visible, markerCaster: marker.castShadow, markerIndex: scene.children.indexOf(marker), materialVisible: material.visible, layersMatch: marker.layers.test(sun.shadow.camera.layers), sourceMatch: source === sun.shadow.map, restoreRects, restorePixels, bakeColorDrawsSkipped, staticCasters: casters.filter(c => !c.dynamic).length, dynamicCasters: casters.filter(c => c.dynamic).length}),
    dispose() {
      if (disposed) return;
      disposed = true;
      if (filterSubmission && renderer.renderBufferDirect === filterSubmission) renderer.renderBufferDirect = submit;
      disable();
      releaseCache();
      scene.remove(marker);
      geometry.dispose();
      material.dispose();
    },
  };
}
