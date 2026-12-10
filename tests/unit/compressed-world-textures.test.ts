import {readFileSync} from 'node:fs';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {RGBA_ASTC_6x6_Format, RGBA_ASTC_8x8_Format, RGBA_ASTC_10x10_Format} from 'three';
import {loadCompressedWorldMap} from '../../world/adventure/compressed-world-textures';

const supported = {ground:true, rockScans:true};
const boulder = '/models/adventure/rock-scans/boulder_01/textures/boulder_01';
const escarpment = '/models/adventure/rock-scans/rock_face_01/textures/rock_face_01';

describe('native world texture formats', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['/textures/alpine-ground/aerial_grass_rock_arm_2k.jpg', 'ground-gpu/alpine-properties', RGBA_ASTC_10x10_Format],
    ['/textures/rock-01/rock_01_arm_2k.jpg', 'ground-gpu/stone-properties', RGBA_ASTC_10x10_Format],
    ['/textures/rock-01/rock_01_nor_gl_2k.jpg', 'ground-gpu/stone-normal', RGBA_ASTC_6x6_Format],
    [boulder + '_diff_2k_runtime.webp', 'rock-gpu/boulder-color', RGBA_ASTC_6x6_Format],
    [boulder + '_nor_gl_2k.jpg', 'rock-gpu/boulder-normal', RGBA_ASTC_6x6_Format],
    [boulder + '_arm_2k.jpg', 'rock-gpu/boulder-properties', RGBA_ASTC_8x8_Format],
    [escarpment + '_diff_2k_runtime.webp', 'rock-gpu/escarpment-color', RGBA_ASTC_6x6_Format],
    [escarpment + '_nor_gl_2k.jpg', 'rock-gpu/escarpment-normal', RGBA_ASTC_6x6_Format],
    [escarpment + '_arm_2k.jpg', 'rock-gpu/escarpment-properties', RGBA_ASTC_8x8_Format],
  ] as const)('loads the shipped mips for %s', async (path, map, format) => {
    const url = '/textures/' + map + '.ktx';
    const asset = readFileSync(new URL('../../public' + url, import.meta.url));
    const request = vi.fn(() => Promise.resolve(new Response(new Uint8Array(asset))));
    const bytes = vi.fn();
    vi.stubGlobal('fetch', request);
    const signal = new AbortController().signal;

    const texture = await loadCompressedWorldMap(path, signal, bytes, supported);

    expect(request).toHaveBeenCalledWith(url, {signal, cache:'force-cache'});
    expect(texture?.format).toBe(format);
    expect(texture?.mipmaps.map(mip => mip.width)).toEqual([2048,1024,512,256,128,64,32,16,8,4,2,1]);
    expect(bytes).toHaveBeenCalledOnce();
    expect(bytes).toHaveBeenCalledWith(asset.length);
  });

  it('keeps the original image route when KTX data describes the wrong format', async () => {
    const normal = readFileSync(new URL('../../public/textures/rock-gpu/boulder-normal.ktx', import.meta.url));
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(new Uint8Array(normal)))));
    const bytes = vi.fn();

    expect(await loadCompressedWorldMap(boulder + '_diff_2k_runtime.webp', new AbortController().signal, bytes, supported)).toBeUndefined();
    expect(bytes).not.toHaveBeenCalled();
  });

  it('can keep the original scan images while using compressed terrain', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const bytes = vi.fn();

    expect(await loadCompressedWorldMap(boulder + '_nor_gl_2k.jpg', new AbortController().signal,
      bytes, {ground:true, rockScans:false})).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });
});
