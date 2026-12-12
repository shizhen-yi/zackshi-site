import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {createProgressiveTextures, loadTextureImage, type TextureTier} from '../../world/adventure/progressive-textures';

const tiers: TextureTier[] = [
  {source: '/textures/ground.jpg', bootstrap: '/textures/bootstrap-ground.webp', sourceBytes: 200, bootstrapBytes: 20},
  {source: '/textures/rock.jpg', bootstrap: '/textures/bootstrap-rock.webp', sourceBytes: 300, bootstrapBytes: 30},
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return {promise, resolve};
}

describe('progressive texture delivery', () => {
  it('decodes a bootstrap request with the returned sampler flags and shares it with early clones', async () => {
    const ready = deferred<void>();
    const manager = new THREE.LoadingManager(ready.resolve);
    const progress = vi.fn();
    manager.onProgress = progress;
    const bitmap = {width: 768, height: 768, close: vi.fn()};
    const loadImage = vi.fn(async () => bitmap);
    const loaded = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn());
    const progressive = createProgressiveTextures(manager, tiers, {loadImage});
    try {
      const map = progressive.loadBootstrap(tiers[0].source, loaded);
      map.flipY = false;
      map.premultiplyAlpha = true;
      const clone = map.clone();

      await ready.promise;

      expect(loadImage).toHaveBeenCalledOnce();
      expect(loadImage).toHaveBeenCalledWith(
        tiers[0].bootstrap, expect.any(AbortSignal), expect.any(Function),
        {flipY: false, premultiplyAlpha: true},
      );
      expect(clone.image).toBe(bitmap);
      expect(map.image).toBe(bitmap);
      expect(loaded).toHaveBeenCalledOnce();
      expect(progress).toHaveBeenCalledWith(tiers[0].bootstrap, 1, 1);
    } finally {
      progressive.dispose();
      vi.unstubAllGlobals();
    }
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it.each([false, true])('only reads texture chunks for live diagnostics (%s)', async diagnostics => {
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('tex'));
        controller.enqueue(new TextEncoder().encode('ture'));
        controller.close();
      },
    }));
    const blob = vi.spyOn(response, 'blob');
    const decode = vi.fn(async (image: Blob) => ({width: image.size, height: 1, close: vi.fn()}));
    vi.stubGlobal('fetch', vi.fn(async () => response));
    vi.stubGlobal('createImageBitmap', decode);
    const onChange = diagnostics ? vi.fn() : undefined;
    let time = 0;
    const stream = createProgressiveTextures(new THREE.LoadingManager(), tiers.slice(0, 1), {
      onChange, now: () => time += 250,
    });
    try {
      const map = new THREE.Texture({width: 1, height: 1} as never);
      stream.register(map, tiers[0].source);
      const result = await stream.start([map]);
      expect(blob).toHaveBeenCalledTimes(diagnostics ? 0 : 1);
      expect(result).toMatchObject({state: 'full', receivedBytes: 7});
      expect(await decode.mock.calls[0][0].text()).toBe('texture');
      if (onChange) expect(onChange).toHaveBeenCalledWith(expect.objectContaining({state: 'streaming', receivedBytes: 3}));
    } finally { stream.dispose(); vi.unstubAllGlobals(); }
  });

  it('passes flipY and premultiplyAlpha to createImageBitmap', async () => {
    const fetchMock = vi.fn(async () => ({ok: true, body: null, blob: async () => new Blob(['image']), headers: {get: () => 'image/jpeg'}}));
    const bitmap = {width: 4, height: 4, close: vi.fn()};
    const createBitmap = vi.fn(async (_blob: Blob, options: unknown) => { expect(options).toEqual({imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none'}); return bitmap as never; });
    vi.stubGlobal('fetch', fetchMock); vi.stubGlobal('createImageBitmap', createBitmap);
    try {
      const result = await loadTextureImage('/full.jpg', new AbortController().signal, () => {}, {flipY: true, premultiplyAlpha: false});
      expect(result).toBe(bitmap); expect(fetchMock).toHaveBeenCalledTimes(1); expect(createBitmap).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('falls back to HTML decoding from the same Blob after bitmap failure', async () => {
    const fetchMock = vi.fn(async () => ({ok: true, body: null, blob: async () => new Blob(['image']), headers: {get: () => 'image/jpeg'}}));
    const createBitmap = vi.fn(async () => { throw new Error('bitmap decode unsupported'); });
    class FakeImage { src = ''; width = 4; height = 4; decode = vi.fn(async () => {}); }
    const createObjectURL = vi.fn(() => 'blob:test'), revokeObjectURL = vi.fn();
    vi.stubGlobal('fetch', fetchMock); vi.stubGlobal('createImageBitmap', createBitmap); vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('URL', {...URL, createObjectURL, revokeObjectURL});
    try {
      const result = await loadTextureImage('/full.jpg', new AbortController().signal, () => {}, {flipY: false, premultiplyAlpha: true});
      expect(result).toBeInstanceOf(FakeImage); expect(fetchMock).toHaveBeenCalledTimes(1); expect(createBitmap).toHaveBeenCalledTimes(1); expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('closes a bitmap that resolves after cancellation before throwing', async () => {
    const wait = deferred<object>();
    const started = deferred<void>();
    vi.stubGlobal('fetch', vi.fn(async () => ({ok: true, body: null, blob: async () => new Blob(['image']), headers: {get: () => 'image/jpeg'}})));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { started.resolve(); return wait.promise; }));
    try {
      const controller = new AbortController();
      const pending = loadTextureImage('/full.jpg', controller.signal, () => {}, {flipY: false, premultiplyAlpha: false});
      await started.promise;
      controller.abort();
      const bitmap = {width: 4, height: 4, close: vi.fn()}; wait.resolve(bitmap);
      await expect(pending).rejects.toThrow(); expect(bitmap.close).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('uses bitmap options only when all shared-clone sampler flags agree', async () => {
    const base = new THREE.Texture({width: 1, height: 1} as never), clone = base.clone();
    base.flipY = true; clone.flipY = false;
    const loadImage = vi.fn(async (_url: string, _signal: AbortSignal, _bytes: (bytes: number) => void, options?: unknown) => ({width: 4, height: 4, options} as never));
    const manager = new THREE.LoadingManager(); const progressive = createProgressiveTextures(manager, tiers, {loadImage});
    progressive.register(base, tiers[0].source); progressive.register(clone, tiers[0].source);
    await progressive.start([base, clone]);
    expect(loadImage.mock.calls[0][3]).toBeUndefined();
    const htmlBaseline = createProgressiveTextures(new THREE.LoadingManager(), tiers, {preferBitmap: false, loadImage});
    const baseline = new THREE.Texture({width: 1, height: 1} as never); htmlBaseline.register(baseline, tiers[0].source); await htmlBaseline.start([baseline]);
    expect(loadImage.mock.calls[1][3]).toBeUndefined();
  });

  it('rewrites only the whitelist and updates clone-shared Sources once', async () => {
    const manager = new THREE.LoadingManager();
    const original = {tag: 'bootstrap', width: 1, height: 1}, replacement = {tag: 'full', width: 1024, height: 1024};
    const texture = new THREE.Texture(original as never);
    texture.flipY = true; texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = THREE.RepeatWrapping; texture.repeat.set(2, 3);
    const clone = texture.clone();
    const originalSource = texture.source;
    const released = new Map<THREE.Texture, THREE.Texture['source']>();
    for (const sampler of [texture, clone]) {
      sampler.addEventListener('dispose', () => released.set(sampler, sampler.source));
    }
    const versionBefore = texture.version;
    const loadImage = vi.fn(async (_url: string, _signal: AbortSignal, onBytes: (bytes: number) => void) => {
      onBytes(11); return replacement as never;
    });
    const progressive = createProgressiveTextures(manager, tiers, {loadImage});
    progressive.register(texture, tiers[0].source); progressive.register(clone, tiers[0].source);
    expect(manager.resolveURL(tiers[0].source)).toBe(tiers[0].bootstrap);
    expect(manager.resolveURL('https://external.example/image.jpg')).toBe('https://external.example/image.jpg');
    const first = progressive.start([texture, clone]);
    expect(progressive.start([texture])).toBe(first);
    const result = await first;
    expect(loadImage).toHaveBeenCalledTimes(1);
    expect(texture.source).toBe(clone.source);
    expect(texture.source).not.toBe(originalSource);
    expect(released.get(texture)).toBe(originalSource);
    expect(released.get(clone)).toBe(originalSource);
    expect(texture.source.data).toBe(replacement);
    expect(clone.flipY).toBe(true); expect(clone.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(clone.wrapS).toBe(THREE.RepeatWrapping); expect(clone.repeat.toArray()).toEqual([2, 3]);
    expect(texture.version).toBeGreaterThan(versionBefore);
    expect(result.state).toBe('partial');
    expect(result.completed).toBe(1);
    expect(result.total).toBe(2);
    expect(result.receivedBytes).toBe(11);
    expect(result.resources[1].state).toBe('missing');
  });

  it('keeps the bootstrap image on failure and reports partial', async () => {
    const manager = new THREE.LoadingManager();
    const original = {tag: 'bootstrap', width: 1, height: 1}, texture = new THREE.Texture(original as never);
    const progressive = createProgressiveTextures(manager, tiers, {loadImage: async () => { throw new Error('network down'); }});
    progressive.register(texture, tiers[0].source);
    const result = await progressive.start([texture]);
    expect(texture.source.data).toBe(original);
    expect(result.state).toBe('partial');
    expect(result.resources[0]).toMatchObject({url: tiers[0].source, state: 'failed', bytes: 0, error: 'network down', targets: 1, sources: 1});
    expect(result.resources[1].state).toBe('missing');
  });

  it('does not report a disabled full-2K baseline when a manifest entry is unregistered', async () => {
    const manager = new THREE.LoadingManager();
    const texture = new THREE.Texture({tag: 'full', width: 1024, height: 1024} as never);
    const progressive = createProgressiveTextures(manager, tiers, {enabled: false});
    progressive.register(texture, tiers[0].source);
    const result = await progressive.start([texture]);
    expect(result.state).toBe('partial');
    expect(result.completed).toBe(1);
    expect(result.resources[1].state).toBe('missing');
    expect(result.resources[1].error).toBe('No live texture registered');
  });

  it('does not treat an empty Texture source as a complete baseline or download target', async () => {
    const manager = new THREE.LoadingManager();
    const texture = new THREE.Texture();
    const loadImage = vi.fn(async () => ({width: 1024, height: 1024}) as never);
    const progressive = createProgressiveTextures(manager, tiers, {enabled: false, loadImage});
    progressive.register(texture, tiers[0].source);
    const result = await progressive.start([texture]);
    expect(loadImage).not.toHaveBeenCalled();
    expect(result.state).toBe('partial');
    expect(result.resources[0]).toMatchObject({state: 'missing', targets: 0, decodedWidth: null, decodedHeight: null});
  });

  it('starts on demand and respects bounded concurrency', async () => {
    const manager = new THREE.LoadingManager();
    const textures = tiers.map(() => new THREE.Texture({tag: 'bootstrap', width: 1, height: 1} as never));
    const pending = tiers.map(() => deferred<object>());
    let active = 0, peak = 0;
    const loadImage = vi.fn(async (url: string) => {
      active += 1; peak = Math.max(peak, active);
      const image = await pending[tiers.findIndex(tier => tier.source === url)].promise;
      active -= 1; return image as never;
    });
    const progressive = createProgressiveTextures(manager, tiers, {loadImage, concurrency: 1});
    textures.forEach((texture, index) => progressive.register(texture, tiers[index].source));
    expect(progressive.snapshot().total).toBe(0);
    const run = progressive.start(textures);
    await Promise.resolve();
    expect(progressive.snapshot().resources.map(resource => resource.state)).toEqual(['loading', 'queued']);
    pending[0].resolve({tag: 'ground-full'}); await Promise.resolve();
    expect(loadImage).toHaveBeenCalledTimes(1);
    pending[1].resolve({tag: 'rock-full'});
    const result = await run;
    expect(peak).toBe(1); expect(result.state).toBe('full'); expect(result.completed).toBe(2);
  });

  it('aborts and closes a late image without mutating Sources after dispose', async () => {
    const manager = new THREE.LoadingManager();
    const original = {tag: 'bootstrap', width: 1, height: 1}, late = {tag: 'late', width: 1024, height: 1024, close: vi.fn()};
    const texture = new THREE.Texture(original as never), wait = deferred<object>();
    let signal!: AbortSignal;
    const progressive = createProgressiveTextures(manager, tiers, {
      loadImage: async (_url, requestSignal) => { signal = requestSignal; return wait.promise as never; },
    });
    progressive.register(texture, tiers[0].source);
    const run = progressive.start([texture]); await Promise.resolve();
    progressive.dispose(); expect(signal.aborted).toBe(true);
    wait.resolve(late); const result = await run;
    expect(result.state).toBe('cancelled'); expect(texture.source.data).toBe(original);
    expect(late.close).toHaveBeenCalledTimes(1);
  });

  it('does not accept a loader result after timeout aborts its signal', async () => {
    const manager = new THREE.LoadingManager();
    const original = {tag: 'bootstrap', width: 1, height: 1}, late = {tag: 'late', width: 1024, height: 1024, close: vi.fn()};
    const texture = new THREE.Texture(original as never); let signal!: AbortSignal;
    const progressive = createProgressiveTextures(manager, tiers, {
      timeoutMs: 1,
      loadImage: async (_url, requestSignal) => { signal = requestSignal; await new Promise(resolve => setTimeout(resolve, 8)); return late as never; },
    });
    progressive.register(texture, tiers[0].source);
    const result = await progressive.start([texture]);
    expect(signal.aborted).toBe(true); expect(texture.source.data).toBe(original);
    expect(result.state).toBe('partial'); expect(result.resources[0].state).toBe('failed');
    expect(late.close).toHaveBeenCalledTimes(1);
  });

  it('continues the queue after an aborted worker instead of leaving later entries queued', async () => {
    const manager = new THREE.LoadingManager();
    const textures = tiers.map(() => new THREE.Texture({width: 1, height: 1} as never));
    const calls: string[] = [];
    const progressive = createProgressiveTextures(manager, tiers, {
      timeoutMs: 1, concurrency: 1,
      loadImage: async (url) => {
        calls.push(url);
        if(url===tiers[0].source){await new Promise(resolve => setTimeout(resolve, 8)); return {width: 1024, height: 1024} as never;}
        return {width: 1024, height: 1024} as never;
      },
    });
    textures.forEach((texture, index) => progressive.register(texture, tiers[index].source));
    const result = await progressive.start(textures);
    expect(calls).toEqual([tiers[0].source, tiers[1].source]);
    expect(result.resources.map(resource => resource.state)).toEqual(['failed', 'full']);
  });

  it('closes owned old and new bitmap handles exactly once on idempotent dispose', async () => {
    const manager = new THREE.LoadingManager();
    const oldImage = {width: 1, height: 1, close: vi.fn()};
    const newImage = {width: 1024, height: 1024, close: vi.fn()};
    const texture = new THREE.Texture(oldImage as never);
    const progressive = createProgressiveTextures(manager, tiers, {loadImage: async () => newImage as never});
    progressive.register(texture, tiers[0].source);
    await progressive.start([texture]);
    progressive.dispose(); progressive.dispose();
    expect(oldImage.close).toHaveBeenCalledTimes(1);
    expect(newImage.close).toHaveBeenCalledTimes(1);
  });
});
