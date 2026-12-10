import {describe, expect, it} from 'vitest';
import {createFrameProfiler} from '../../world/adventure/frame-profiler';

function mockGl(extension: object | null = {TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2}) {
  let available = false, disjoint = false, result = 4_000_000, throwBegin = false;
  const calls: string[] = [];
  const gl = {
    calls,
    setAvailable(value: boolean) { available = value; },
    setDisjoint(value: boolean) { disjoint = value; },
    setResult(value: number) { result = value; },
    setThrowBegin(value: boolean) { throwBegin = value; },
    getExtension: (name: string) => name === 'EXT_disjoint_timer_query_webgl2' ? extension : null,
    createQuery: () => { calls.push('create'); return {}; },
    deleteQuery: () => { calls.push('delete'); },
    beginQuery: () => { calls.push('begin'); if (throwBegin) throw new Error('begin failed'); },
    endQuery: () => { calls.push('end'); },
    getQueryParameter: (_query: unknown, parameter: unknown) => parameter === 3 ? available : result,
    getParameter: () => disjoint,
    QUERY_RESULT_AVAILABLE: 3,
    QUERY_RESULT: 4,
  };
  return gl;
}

describe('debug frame profiler', () => {
  it('reports CPU only when WebGL2 timer extension is unavailable', () => {
    let time = 0;
    const profiler = createFrameProfiler(mockGl(null), {now: () => time});
    profiler.beginFrame(); time = 2; profiler.beforeRender(); time = 5; profiler.afterRender();
    const snapshot = profiler.snapshot();
    expect(snapshot.gpuSupported).toBe(false);
    expect(snapshot.gpuSamples).toBe(0);
    expect(snapshot.cpuUpdateAvgMs).toBe(2);
    expect(snapshot.cpuSubmitAvgMs).toBe(3);
  });

  it('ends one sampled query and collects it only after QUERY_RESULT_AVAILABLE', () => {
    let time = 0;
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {now: () => time, sampleEveryFrames: 1});
    profiler.beginFrame(); time = 2; profiler.beforeRender(); time = 5; profiler.afterRender();
    expect(gl.calls).toEqual(['create', 'begin', 'end']);
    expect(profiler.snapshot().gpuSamples).toBe(0);
    gl.setAvailable(true);
    expect(profiler.snapshot().gpuSamples).toBe(1);
    expect(profiler.snapshot().gpuAvgMs).toBe(4);
    expect(profiler.snapshot().gpuStarted).toBe(1);
    expect(profiler.snapshot().gpuCompleted).toBe(1);
    expect(profiler.snapshot().gpuMaxMs).toBe(4);
  });

  it('drops disjoint queries and releases pending handles on context loss', () => {
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {sampleEveryFrames: 1});
    profiler.beginFrame(); profiler.beforeRender(); profiler.afterRender();
    gl.setDisjoint(true);
    expect(profiler.snapshot().gpuSamples).toBe(0);
    expect(profiler.snapshot().gpuDisjoint).toBe(1);
    expect(profiler.snapshot().gpuStarted).toBe(1);
    profiler.contextLost();
    profiler.dispose();
    expect(gl.calls.filter(call => call === 'delete')).toHaveLength(1);
    expect(profiler.snapshot().gpuSupported).toBe(false);
  });

  it('does not start a new query after context loss', () => {
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {sampleEveryFrames: 1});
    profiler.contextLost();
    profiler.beginFrame(); profiler.beforeRender(); profiler.afterRender();
    expect(gl.calls).toEqual([]);
    expect(profiler.snapshot().gpuPending).toBe(false);
  });

  it('reports query API errors and the longest pending age', () => {
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {sampleEveryFrames: 1});
    gl.setThrowBegin(true);
    profiler.beginFrame(); profiler.beforeRender(); profiler.afterRender();
    expect(profiler.snapshot().gpuErrors).toBe(1);

    gl.setThrowBegin(false);
    profiler.beginFrame(); profiler.beforeRender(); profiler.afterRender();
    profiler.beginFrame();
    profiler.beginFrame();
    expect(profiler.snapshot().gpuStarted).toBe(1);
    expect(profiler.snapshot().gpuMaxPendingFrames).toBe(2);
  });

  it('removes an old GPU maximum when the rolling window advances', () => {
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {sampleEveryFrames: 1, maxSamples: 2});
    profiler.beginFrame(); profiler.beforeRender(); profiler.afterRender();
    gl.setAvailable(true); gl.setResult(100_000_000);
    profiler.beginFrame(); profiler.beforeRender();
    gl.setAvailable(false);
    profiler.afterRender();
    gl.setResult(2_000_000);
    gl.setAvailable(true);
    profiler.beginFrame(); profiler.beforeRender();
    gl.setAvailable(false);
    profiler.afterRender();
    gl.setResult(3_000_000);
    gl.setAvailable(true);
    profiler.beginFrame();
    expect(profiler.snapshot().gpuSamples).toBe(2);
    expect(profiler.snapshot().gpuMaxMs).toBe(3);
  });

  it('ends and clears an active query when reset starts a fresh window', () => {
    const gl = mockGl();
    const profiler = createFrameProfiler(gl, {sampleEveryFrames: 1});
    profiler.beginFrame(); profiler.beforeRender();
    profiler.reset();
    expect(gl.calls).toEqual(['create', 'begin', 'end', 'delete']);
    expect(profiler.snapshot().frames).toBe(0);
    expect(profiler.snapshot().cpuWindowFrames).toBe(0);
    expect(profiler.snapshot().gpuWindowSamples).toBe(0);
    expect(profiler.snapshot().gpuStarted).toBe(0);
    expect(profiler.snapshot().gpuCompleted).toBe(0);
    expect(profiler.snapshot().gpuDisjoint).toBe(0);
    expect(profiler.snapshot().gpuErrors).toBe(0);
    expect(profiler.snapshot().gpuMaxPendingFrames).toBe(0);
    expect(profiler.snapshot().gpuMaxMs).toBe(0);
  });
});
