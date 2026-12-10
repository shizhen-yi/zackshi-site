import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createPostFX } from "../../world/core/postfx";
import { createRenderer, type Scene } from "../../world/core/renderer";

vi.mock("../../world/core/postfx", () => ({
  createPostFX: vi.fn(() => ({ resize: vi.fn(), begin: vi.fn(), render: vi.fn(), dispose: vi.fn() })),
}));

let renderer: ReturnType<typeof createRenderer>;
let canvas: HTMLCanvasElement;
let documentState: EventTarget & { hidden: boolean };
let scene: Scene;
let fatal = vi.fn<() => void>();
let contextLost: boolean;
let frames: Map<number, FrameRequestCallback>;

function tick(now: number) {
  const callbacks = [...frames.entries()];
  for (const [id, callback] of callbacks) {
    frames.delete(id);
    callback(now);
  }
}
function lose() {
  contextLost = true;
  const event = new Event("webglcontextlost", { cancelable: true });
  canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers();
  contextLost = false;
  frames = new Map();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    devicePixelRatio: 1, matchMedia: () => ({ matches: false }),
  }));
  documentState = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", documentState);
  vi.stubGlobal("navigator", { userAgent: "Desktop" });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  canvas = Object.assign(new EventTarget(), {
    width: 1, height: 1,
    getBoundingClientRect: () => ({ width: 640, height: 480 }),
    getContext: () => ({
      MAX_VIEWPORT_DIMS: 0, MAX_TEXTURE_SIZE: 1, MAX_RENDERBUFFER_SIZE: 2,
      getParameter: (parameter: number) => parameter === 0 ? new Int32Array([4096, 4096]) : 4096,
      isContextLost: () => contextLost,
    }),
  }) as unknown as HTMLCanvasElement;
  scene = { resize: vi.fn(), update: vi.fn(), draw: vi.fn() };
  fatal = vi.fn();
  renderer = createRenderer(canvas, { onFatal: fatal });
  renderer.setScene(scene);
  renderer.start();
});

afterEach(() => {
  renderer.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

test("hidden tabs stop scheduling and resume with zero dt and continuous simulation time", () => {
  tick(1_000);
  tick(1_016);
  expect(scene.update).toHaveBeenLastCalledWith(0.016, 0.016);
  documentState.hidden = true;
  documentState.dispatchEvent(new Event("visibilitychange"));
  expect(frames.size).toBe(0);
  tick(11_016);
  expect(scene.update).toHaveBeenCalledTimes(2);
  documentState.hidden = false;
  documentState.dispatchEvent(new Event("visibilitychange"));
  tick(11_016);
  expect(scene.update).toHaveBeenLastCalledWith(0, 0.016);
  tick(11_032);
  expect(scene.update).toHaveBeenLastCalledWith(0.016, 0.032);
});

test("a foreground stall is clamped and update runs before the scene target is bound", () => {
  tick(1_000);
  tick(5_000);
  expect(scene.update).toHaveBeenLastCalledWith(1 / 30, 1 / 30);
  const post = vi.mocked(createPostFX).mock.results[0].value;
  expect(vi.mocked(scene.update).mock.invocationCallOrder[0]).toBeLessThan(post.begin.mock.invocationCallOrder[0]);
  expect(post.begin.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(scene.draw).mock.invocationCallOrder[0]);
  expect(vi.mocked(scene.draw).mock.invocationCallOrder[0]).toBeLessThan(post.render.mock.invocationCallOrder[0]);
});

test("restoration rebuilds post effects and resizes the scene without resetting time", () => {
  tick(1_000);
  tick(1_016);
  lose();
  expect(frames.size).toBe(0);
  contextLost = false;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(createPostFX).toHaveBeenCalledTimes(2);
  expect(scene.resize).toHaveBeenCalledTimes(2);
  expect(scene.resize).toHaveBeenLastCalledWith(640, 480);
  tick(10_000);
  expect(scene.update).toHaveBeenLastCalledWith(0, 0.016);
  vi.advanceTimersByTime(6_000);
  expect(fatal).not.toHaveBeenCalled();
});

test("an unrecovered context reports fatal exactly once and never restarts", () => {
  lose();
  vi.advanceTimersByTime(4_999);
  expect(fatal).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(fatal).toHaveBeenCalledTimes(1);
  contextLost = false;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  renderer.start();
  expect(frames.size).toBe(0);
  vi.advanceTimersByTime(10_000);
  expect(fatal).toHaveBeenCalledTimes(1);
});

test("stop cancels recovery timers and listeners; start is idempotent", () => {
  renderer.start();
  expect(frames.size).toBe(1);
  expect(createPostFX).toHaveBeenCalledTimes(1);
  lose();
  renderer.stop();
  contextLost = false;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  vi.advanceTimersByTime(6_000);
  expect(fatal).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
  renderer.start();
  expect(frames.size).toBe(1);
  expect(createPostFX).toHaveBeenCalledTimes(2);
});
