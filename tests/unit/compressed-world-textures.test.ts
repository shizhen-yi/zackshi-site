import {readFileSync} from 'node:fs';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {RGBA_ASTC_6x6_Format, RGBA_ASTC_8x8_Format, RGBA_ASTC_10x10_Format} from 'three';
import {loadCompressedWorldMap} from '../../world/adventure/compressed-world-textures';

const supported = {ground:true, rockScans:true};
const compactSupported = {...supported, compact:true};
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

  it('requests and parses only the existing 1024-and-smaller mips', async () => {
    const url = '/textures/ground-gpu/stone-color.ktx';
    const asset = readFileSync(new URL('../../public' + url, import.meta.url));
    const blockSize = 6;
    let suffixBytes = 0;
    for (let width = 1024; width >= 1; width /= 2) suffixBytes += 4 + Math.ceil(width / blockSize) ** 2 * 16;
    const suffix = asset.subarray(asset.length - suffixBytes);
    const request = vi.fn(() => Promise.resolve(new Response(suffix, {
      status:206,
      headers:{'Content-Range':`bytes ${asset.length - suffixBytes}-${asset.length - 1}/${asset.length}`},
    })));
    const bytes = vi.fn();
    vi.stubGlobal('fetch', request);

    const texture = await loadCompressedWorldMap('/textures/rock-01/rock_01_diff_2k.jpg', new AbortController().signal, bytes, compactSupported);

    expect(request).toHaveBeenCalledWith(url, {signal:expect.any(AbortSignal), cache:'force-cache', headers:{Range:`bytes=-${suffixBytes}`}});
    expect(texture?.width).toBe(1024);
    expect(texture?.mipmaps.map(mip => mip.width)).toEqual([1024,512,256,128,64,32,16,8,4,2,1]);
    expect(bytes).toHaveBeenCalledWith(suffixBytes);
  });

  it('uses the original full-response validation when a server ignores Range', async () => {
    const url = '/textures/ground-gpu/stone-color.ktx';
    const asset = readFileSync(new URL('../../public' + url, import.meta.url));
    const request = vi.fn(() => Promise.resolve(new Response(new Uint8Array(asset), {status:200})));
    const bytes = vi.fn();
    vi.stubGlobal('fetch', request);

    const texture = await loadCompressedWorldMap('/textures/rock-01/rock_01_diff_2k.jpg', new AbortController().signal, bytes, compactSupported);

    expect(texture?.width).toBe(2048);
    expect(texture?.mipmaps).toHaveLength(12);
    expect(bytes).toHaveBeenCalledWith(asset.length);
  });

  it('rejects a compact response with an incorrect range or length', async () => {
    const url = '/textures/ground-gpu/stone-color.ktx';
    const asset = readFileSync(new URL('../../public' + url, import.meta.url));
    const suffixBytes = asset.length - 64 - 28 - (Math.ceil(2048 / 6) ** 2 * 16 + 4);
    const suffix = asset.subarray(asset.length - suffixBytes);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(suffix, {
      status:206,
      headers:{'Content-Range':`bytes 0-${suffixBytes - 1}/${asset.length}`},
    }))));
    const bytes = vi.fn();

    expect(await loadCompressedWorldMap('/textures/rock-01/rock_01_diff_2k.jpg', new AbortController().signal, bytes, compactSupported)).toBeUndefined();
    expect(bytes).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(suffix, {
      status:206,
      headers:{
        'Content-Range':`bytes ${asset.length - suffixBytes}-${asset.length - 1}/${asset.length}`,
        'Content-Length':String(suffixBytes - 1),
      },
    }))));
    expect(await loadCompressedWorldMap('/textures/rock-01/rock_01_diff_2k.jpg', new AbortController().signal, bytes, compactSupported)).toBeUndefined();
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
