import { afterEach, expect, test, vi } from "vitest";
import { createStoneSurface } from "../../world/scenes/stone-surface";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function fakeGl() {
  const calls = { texImage: [] as unknown[][], deleted: [] as unknown[] };
  let nextTexture = 0;
  const gl = {
    TEXTURE_2D: 1, RGBA8: 2, SRGB8_ALPHA8: 3, RGBA: 4, UNSIGNED_BYTE: 5,
    TEXTURE_MIN_FILTER: 6, LINEAR_MIPMAP_LINEAR: 7, TEXTURE_MAG_FILTER: 8,
    LINEAR: 9, TEXTURE_WRAP_S: 10, TEXTURE_WRAP_T: 11, REPEAT: 12, TEXTURE0: 20,
    createTexture: () => ({ id: nextTexture++ }),
    bindTexture: vi.fn(),
    texImage2D: (...args: unknown[]) => calls.texImage.push(args),
    texParameteri: vi.fn(),
    generateMipmap: vi.fn(),
    getExtension: vi.fn(() => null),
    deleteTexture: (texture: unknown) => calls.deleted.push(texture),
    activeTexture: vi.fn(),
    getUniformLocation: vi.fn(() => null),
    uniform1i: vi.fn(),
    uniform1f: vi.fn(),
  } as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

afterEach(() => vi.unstubAllGlobals());

test("failed asset aborts peers and closes late bitmaps without uploading after dispose", async () => {
  const { gl, calls } = fakeGl();
  const normal = deferred<{ ok: boolean; blob: () => Promise<unknown> }>();
  const arm = deferred<{ ok: boolean; blob: () => Promise<unknown> }>();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.includes("diff")) return Promise.reject(new Error("missing albedo"));
    return url.includes("nor") ? normal.promise : arm.promise;
  }));
  const bitmaps = [
    { close: vi.fn() },
    { close: vi.fn() },
  ];
  let bitmapIndex = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: unknown, options: unknown) => {
    expect(options).toEqual({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    return bitmaps[bitmapIndex++];
  }));

  const surface = createStoneSurface(gl);
  surface.dispose();
  normal.resolve({ ok: true, blob: async () => ({}) });
  arm.resolve({ ok: true, blob: async () => ({}) });
  await expect(surface.ready).resolves.toBe(false);

  expect(bitmaps.every((bitmap) => bitmap.close.mock.calls.length === 1)).toBe(true);
  expect(calls.texImage).toHaveLength(3); // fallback only; no late upload after dispose
  expect(calls.deleted).toHaveLength(3);
});

test("a failed asset aborts slower fetches and still closes their late bitmaps", async () => {
  const { gl, calls } = fakeGl();
  const normal = deferred<{ ok: boolean; blob: () => Promise<unknown> }>();
  const arm = deferred<{ ok: boolean; blob: () => Promise<unknown> }>();
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init: { signal: AbortSignal }) => {
    signals.push(init.signal);
    if (url.includes("diff")) return Promise.reject(new Error("missing albedo"));
    return url.includes("nor") ? normal.promise : arm.promise;
  }));
  const bitmaps = [{ close: vi.fn() }, { close: vi.fn() }];
  let bitmapIndex = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmaps[bitmapIndex++]));

  const surface = createStoneSurface(gl);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(signals).toHaveLength(3);
  expect(signals[1].aborted).toBe(true);
  expect(signals[2].aborted).toBe(true);
  normal.resolve({ ok: true, blob: async () => ({}) });
  arm.resolve({ ok: true, blob: async () => ({}) });
  await expect(surface.ready).resolves.toBe(false);

  expect(bitmaps.every((bitmap) => bitmap.close.mock.calls.length === 1)).toBe(true);
  expect(calls.texImage).toHaveLength(3);
  expect(surface.loaded).toBe(false);
});

