import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {Mesh, PlaneGeometry} from 'three';
import {afterEach, expect, it, vi} from 'vitest';
import {arrivalTerrainIndex} from '../../world/adventure/arrival-terrain-index';

afterEach(() => vi.unstubAllGlobals());

// Hash the original little-endian Uint16 buffers, including winding and vertex order.
it.each([
  ['basin', 145152, 'b0aabfe392d58cd5c051b275ae31c893dc27756b7697d333d98bf60dd7f5e8c5'],
  ['mountain', 103680, 'ae6566b962232827b2d997bd0d8654673d7bd552526184b0eea97a9d3413c0df'],
] as const)('restores every %s triangle only for the aerial pass', async (asset, count, hash) => {
  vi.stubGlobal('fetch', async (url: string) => new Response(new Uint8Array(await readFile('public' + url))));
  const source = new PlaneGeometry(1, 1, 240, 240);
  const mesh = new Mesh(source);
  const terrain = arrivalTerrainIndex(mesh, asset, count);
  await terrain.load();
  terrain.draw(() => {
    expect(mesh.geometry.getAttribute('position')).toBe(source.getAttribute('position'));
    const index = mesh.geometry.getIndex()!;
    expect(index.count).toBe(count);
    expect(createHash('sha256').update(new Uint8Array(index.array.buffer)).digest('hex')).toBe(hash);
  });
  expect(mesh.geometry).toBe(source);
  terrain.dispose();
});

it('keeps the complete mesh if a stream is truncated, stale or outside the vertex grid', async () => {
  const mesh = new Mesh(new PlaneGeometry(1, 1, 240, 240));
  const source = mesh.geometry;
  const terrain = arrivalTerrainIndex(mesh, 'basin', 3);
  for (const data of [new Uint8Array([1]), gzipSync(new Uint16Array([1])), gzipSync(new Uint16Array([58080, 1, 0]))]) {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(data)));
    await terrain.load();
    terrain.draw(() => expect(mesh.geometry).toBe(source));
  }
  terrain.dispose();
});
