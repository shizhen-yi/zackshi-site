import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {compileScene} from '../../world/adventure/compile-scene';

function fixture(options: {parallel?: boolean; ready?: boolean} = {}) {
  let ready = options.ready ?? false;
  const nativeProgram = {};
  const programs = options.parallel === false ? null : [{program: nativeProgram}];
  const compile = vi.fn();
  const rawRenderer = {
    info: {programs},
    compile,
    getContext: () => ({
      getExtension: () => options.parallel === false ? null : {COMPLETION_STATUS_KHR: 0x91B1},
      getProgramParameter: () => ready,
    }),
    setReady(value: boolean) {ready = value;},
  };
  const renderer = rawRenderer as unknown as Pick<THREE.WebGLRenderer, 'compile' | 'getContext' | 'info'>;
  return {renderer, compile, nativeProgram, setReady: rawRenderer.setReady};
}

describe('public scene compilation adapter', () => {
  it('compiles synchronously and resolves without parallel extension', async () => {
    const f = fixture({parallel: false});
    await compileScene({renderer: f.renderer, scene: new THREE.Scene(), camera: new THREE.Camera(), signal: new AbortController().signal});
    expect(f.renderer.compile).toHaveBeenCalledTimes(1);
  });

  it('polls native r184 program handles until KHR completion', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const controller = new AbortController();
      const run = compileScene({renderer: f.renderer, scene: new THREE.Scene(), camera: new THREE.Camera(), signal: controller.signal, pollIntervalMs: 5});
      f.setReady(true);
      await vi.advanceTimersByTimeAsync(5);
      await expect(run).resolves.toBeUndefined();
      expect(f.compile).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects immediately on abort or context loss and clears polling', async () => {
    vi.useFakeTimers();
    try {
      const first = fixture();
      const abort = new AbortController();
      const pending = compileScene({renderer: first.renderer, scene: new THREE.Scene(), camera: new THREE.Camera(), signal: abort.signal, pollIntervalMs: 10});
      abort.abort();
      await expect(pending).rejects.toMatchObject({name: 'AbortError'});

      const second = fixture();
      const contextLost = new AbortController();
      const lost = compileScene({renderer: second.renderer, scene: new THREE.Scene(), camera: new THREE.Camera(), signal: new AbortController().signal, contextLost: contextLost.signal, pollIntervalMs: 10});
      contextLost.abort();
      await expect(lost).rejects.toMatchObject({name: 'ContextLostError'});
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes compile errors through', async () => {
    const f = fixture({parallel: false});
    const error = new Error('shader compile failed');
    f.compile.mockImplementation(() => {throw error;});
    await expect(compileScene({renderer: f.renderer, scene: new THREE.Scene(), camera: new THREE.Camera(), signal: new AbortController().signal})).rejects.toBe(error);
  });

  it('prepares a single object with scene settings and stops polling at the deadline', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
    try {
      const f = fixture();
      const field = new THREE.Points();
      const scene = new THREE.Scene();
      const camera = new THREE.Camera();
      const pending = compileScene({
        renderer: f.renderer, scene: field, targetScene: scene, camera,
        signal: new AbortController().signal, timeoutMs: 25, pollIntervalMs: 5,
      });
      const result = expect(pending).rejects.toMatchObject({name: 'TimeoutError'});
      expect(f.compile).toHaveBeenCalledWith(field, camera, scene);
      await vi.advanceTimersByTimeAsync(25);
      await result;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
