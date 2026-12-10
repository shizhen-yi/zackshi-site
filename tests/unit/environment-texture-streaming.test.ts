import {describe, expect, it, vi, afterEach, beforeAll} from 'vitest';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import manifest from '../../public/textures/bootstrap/manifest.json';
import {buildEnvironment} from '../../world/adventure/environment';

import {buildPreparedLandscape} from '../../world/adventure/build-prepared-landscape';
import {packLandscape, unpackLandscape, type LandscapeBuffers} from '../../world/adventure/landscape-buffers';

let landscape: LandscapeBuffers;
beforeAll(() => {
  // Production builds bake the landscape once. Give each scene its own geometry
  // wrappers while the fixture keeps the original, read-only mesh buffers.
  landscape = packLandscape(buildPreparedLandscape(false)).data;
});

const sixBaseUrls = manifest.textures.slice(0, 6).map(texture => texture.source);

function gltfFixture() {
  const scene = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    map: new THREE.Texture({width: 1, height: 1}),
    normalMap: new THREE.Texture({width: 1, height: 1}),
    roughnessMap: new THREE.Texture({width: 1, height: 1}),
  });
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material));
  return {scene};
}

function loaderHarness(failedUrl?: string) {
  const loadCalls: string[] = [];
  const textureLoad = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(function(this: THREE.TextureLoader, url: string, onLoad?: (texture: THREE.Texture) => void) {
    loadCalls.push(url);
    const texture = new THREE.Texture();
    const manager = this.manager;
    manager.itemStart(url);
    queueMicrotask(() => {
      if (url === failedUrl) {
        manager.itemError(url);
        manager.itemEnd(url);
        return;
      }
      texture.image = {width: 1, height: 1};
      texture.needsUpdate = true;
      onLoad?.(texture);
      manager.itemEnd(url);
    });
    return texture;
  } as typeof THREE.TextureLoader.prototype.load);

  const gltfLoad = vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation(function(this: GLTFLoader, url: string, onLoad?: (gltf: {scene: THREE.Group}) => void) {
    loadCalls.push(url);
    const manager = this.manager;
    manager.itemStart(url);
    queueMicrotask(() => {
      onLoad?.(gltfFixture());
      manager.itemEnd(url);
    });
  } as typeof GLTFLoader.prototype.load);

  return {loadCalls, textureLoad, gltfLoad};
}

function sceneFixture() {
  return new THREE.Scene();
}

function installCanvasStub() {
  const context = {clearRect: vi.fn(), fillText: vi.fn(), font: '', letterSpacing: '', fillStyle: ''};
  const documentStub = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element: ${tag}`);
      return {width: 0, height: 0, getContext: (kind: string) => kind === '2d' ? context : null};
    },
  };
  vi.stubGlobal('document', documentStub);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('buildEnvironment texture streaming wiring', () => {
  it('does not start staged rock loads after disposal', async () => {
    installCanvasStub();
    const harness = loaderHarness();
    const requestFrame = vi.fn(() => 1);
    const cancelFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);
    const scene = sceneFixture();
    const environment = buildEnvironment(scene, undefined, undefined, {progressiveTextures:false});

    expect(requestFrame).toHaveBeenCalledTimes(1);
    environment.dispose();
    await environment.ready;
    expect(cancelFrame).toHaveBeenCalledWith(1);
    expect(harness.gltfLoad).not.toHaveBeenCalled();
    expect(scene.getObjectByName('AdventureEnvironment')).toBeUndefined();
  });

  it('loads the basin maps, rainforest textures and both GLTF groups before streaming', async () => {
    installCanvasStub();
    const harness = loaderHarness();
    const snapshots: Array<{state: string; total: number; completed: number; fullQualityReady: boolean}> = [];
    const environment = buildEnvironment(sceneFixture(), undefined, undefined, {
      progressiveTextures: false,
      prepared: unpackLandscape(landscape),
      onTextureStreaming: snapshot => snapshots.push({
        state: snapshot.state,
        total: snapshot.total,
        completed: snapshot.completed,
        fullQualityReady: snapshot.fullQualityReady,
      }),
    });

    // LoadingManager must settle the ground maps and both asynchronous GLTF callbacks.
    expect(snapshots.at(-1)).toMatchObject({state: 'bootstrap', total: 0, completed: 0, fullQualityReady: false});
    const pendingFull = environment.startFullQuality();
    expect(snapshots.at(-1)?.state).toBe('bootstrap');
    await environment.ready;
    expect(harness.loadCalls.filter(url => url.startsWith('/textures/')).sort()).toEqual(
      [...sixBaseUrls, ...['moss-loam','old-growth-bark','old-growth-normal','spring-reflections']
        .map(name => `/textures/rainforest/${name}.webp`)].sort(),
    );
    expect(harness.loadCalls.filter(url => url.endsWith('.gltf'))).toHaveLength(2);

    const full = await pendingFull;
    expect(full).toMatchObject({state: 'full', total: manifest.textures.length, completed: manifest.textures.length});
    expect(snapshots.at(-1)).toMatchObject({state: 'full', total: 12, completed: 12, fullQualityReady: true});
    environment.dispose();
  });

  it('propagates a bootstrap map failure as degraded and never reports full quality', async () => {
    installCanvasStub();
    const failedUrl = sixBaseUrls[1];
    loaderHarness(failedUrl);
    const snapshots: Array<{state: string; startupDegraded: boolean; fullQualityReady: boolean}> = [];
    const environmentScene = sceneFixture();
    const environment = buildEnvironment(environmentScene, undefined, undefined, {
      progressiveTextures: false,
      prepared: unpackLandscape(landscape),
      onTextureStreaming: snapshot => snapshots.push({
        state: snapshot.state,
        startupDegraded: snapshot.startupDegraded,
        fullQualityReady: snapshot.fullQualityReady,
      }),
    });

    await environment.ready;
    expect(environment.degraded()).toBe(true);
    const basin = environmentScene.getObjectByName('BasinSurface') as THREE.Mesh;
    expect((basin.material as THREE.MeshStandardMaterial).normalMap).toBeNull();
    await environment.startFullQuality();
    expect(snapshots.at(-1)).toMatchObject({state: 'partial', startupDegraded: true, fullQualityReady: false});
    environment.dispose();
  });
});
