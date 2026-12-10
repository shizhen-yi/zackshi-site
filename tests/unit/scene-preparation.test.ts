import {describe, expect, it, vi} from 'vitest';
import {prepareScene} from '../../world/adventure/scene-preparation';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {resolve = res; reject = rej;});
  return {promise, resolve, reject};
}

describe('scene preparation orchestration', () => {
  it('waits for compile to settle before an abort completes and skips upload/bake', async () => {
    const controller = new AbortController();
    const pending = deferred<void>();
    const upload = vi.fn(), bake = vi.fn();
    let nextFrames = 0;
    const run = prepareScene({
      compile: () => pending.promise,
      resources: () => ['a'],
      upload,
      bake,
      signal: controller.signal,
      nextFrame: async () => {nextFrames += 1;},
    });
    await Promise.resolve();
    controller.abort();
    pending.resolve();
    await expect(run).rejects.toMatchObject({name: 'AbortError'});
    expect(nextFrames).toBe(1);
    expect(upload).not.toHaveBeenCalled();
    expect(bake).not.toHaveBeenCalled();
  });

  it('remains pending while an aborted compile is still pending, then rejects after settle', async () => {
    const controller = new AbortController();
    const pending = deferred<void>();
    const run = prepareScene({
      compile: () => pending.promise,
      resources: () => ['a'],
      upload: vi.fn(),
      bake: vi.fn(),
      signal: controller.signal,
      nextFrame: async () => {},
    });
    await Promise.resolve();
    controller.abort();
    let settled = false;
    void run.then(() => {settled = true;}, () => {settled = true;});
    await Promise.resolve();
    expect(settled).toBe(false);
    pending.resolve();
    await expect(run).rejects.toMatchObject({name: 'AbortError'});
    expect(settled).toBe(true);
  });

  it('does not compile or upload when the initial nextFrame is cancelled', async () => {
    const controller = new AbortController();
    const pendingFrame = deferred<void>();
    const compile = vi.fn(async () => {}), upload = vi.fn(), bake = vi.fn();
    const run = prepareScene({
      compile,
      resources: () => ['a'],
      upload,
      bake,
      signal: controller.signal,
      nextFrame: () => pendingFrame.promise,
    });
    controller.abort();
    pendingFrame.resolve();
    await expect(run).rejects.toMatchObject({name: 'AbortError'});
    expect(compile).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(bake).not.toHaveBeenCalled();
  });

  it('deduplicates textures and yields when the injected clock exceeds the 4ms budget', async () => {
    let time = 0;
    const uploaded: string[] = [], stages: string[] = [], progress: number[] = [];
    let nextFrames = 0;
    const textures = ['a', 'a', 'b', 'c'];
    await prepareScene({
      compile: async () => {},
      resources: () => textures,
      upload: texture => {uploaded.push(texture); time += 5;},
      bake: () => {uploaded.push('bake');},
      signal: new AbortController().signal,
      nextFrame: async () => {nextFrames += 1; time += 1;},
      onProgress: fraction => progress.push(fraction),
      onStage: stage => stages.push(stage),
      now: () => time,
    });
    expect(uploaded).toEqual(['a', 'b', 'c', 'bake']);
    expect(progress).toEqual([1 / 3, 2 / 3, 1]);
    expect(nextFrames).toBe(4);
    expect(stages).toEqual(['frame', 'compile', 'upload', 'upload', 'upload', 'bake', 'done']);
  });

  it('preserves successful ordering and propagates compile errors without baking', async () => {
    const events: string[] = [];
    const compileError = new Error('compile failed');
    await expect(prepareScene({
      compile: async () => {events.push('compile'); throw compileError;},
      resources: () => ['a'],
      upload: () => events.push('upload'),
      bake: () => {events.push('bake');},
      signal: new AbortController().signal,
      nextFrame: async () => {events.push('frame');},
    })).rejects.toBe(compileError);
    expect(events).toEqual(['frame', 'compile']);

    events.length = 0;
    await prepareScene({
      compile: async () => {events.push('compile');},
      resources: () => ['a'],
      upload: () => events.push('upload'),
      bake: () => {events.push('bake');},
      signal: new AbortController().signal,
      nextFrame: async () => {events.push('frame');},
    });
    expect(events).toEqual(['frame', 'compile', 'upload', 'frame', 'bake']);
  });

  it('propagates an upload error and never reaches bake', async () => {
    const uploadError = new Error('texture upload failed');
    const bake = vi.fn();
    await expect(prepareScene({
      compile: async () => {},
      resources: () => ['a', 'b'],
      upload: texture => {if (texture === 'b') throw uploadError;},
      bake,
      signal: new AbortController().signal,
      nextFrame: async () => {},
    })).rejects.toBe(uploadError);
    expect(bake).not.toHaveBeenCalled();
  });

  it('awaits asynchronous baking and skips the ready stage when it is cancelled', async () => {
    const controller = new AbortController();
    const pendingBake = deferred<void>(), entered = deferred<void>();
    const stages: string[] = [];
    const run = prepareScene({
      compile: async () => {},
      resources: () => [],
      upload: vi.fn(),
      bake: () => {entered.resolve(); return pendingBake.promise;},
      signal: controller.signal,
      nextFrame: async () => {},
      onStage: stage => stages.push(stage),
    });
    await entered.promise;
    expect(stages.at(-1)).toBe('bake');
    controller.abort();
    pendingBake.resolve();
    await expect(run).rejects.toMatchObject({name: 'AbortError'});
    expect(stages).not.toContain('done');
  });
});
