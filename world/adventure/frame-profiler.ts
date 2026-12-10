export type FrameProfilerSnapshot = {
  frames: number;
  cpuUpdateAvgMs: number;
  cpuUpdateP95Ms: number;
  cpuSubmitAvgMs: number;
  cpuSubmitP95Ms: number;
  cpuWindowFrames: number;
  gpuSupported: boolean;
  /** Queries successfully begun on the GPU. */
  gpuStarted: number;
  /** Queries whose result became available and was read (including invalid results). */
  gpuCompleted: number;
  /** Frames discarded because GPU_DISJOINT_EXT was true. */
  gpuDisjoint: number;
  /** Query API failures, excluding cleanup failures during context loss/dispose. */
  gpuErrors: number;
  /** Greatest frame age observed for a pending query before it completed/dropped. */
  gpuMaxPendingFrames: number;
  gpuSamples: number;
  /** Maximum valid GPU duration in the current rolling sample window. */
  gpuMaxMs: number;
  gpuPending: boolean;
  gpuWindowSamples: number;
  gpuAvgMs: number;
  gpuP95Ms: number;
};

export type FrameProfilerOptions = {
  sampleEveryFrames?: number;
  maxSamples?: number;
  now?: () => number;
};

type Query = {query: unknown; frame: number};
type TimerGL = {
  getExtension(name: string): {TIME_ELAPSED_EXT: unknown; GPU_DISJOINT_EXT: unknown} | null;
  createQuery(): unknown;
  deleteQuery(query: unknown): void;
  beginQuery(target: unknown, query: unknown): void;
  endQuery(target: unknown): void;
  getQueryParameter(query: unknown, parameter: unknown): unknown;
  getParameter(parameter: unknown): unknown;
  QUERY_RESULT_AVAILABLE: unknown;
  QUERY_RESULT: unknown;
};

function percentile(samples: readonly number[], fraction: number) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))];
}

function aggregate(samples: readonly number[]) {
  if (!samples.length) return {avg: 0, p95: 0};
  return {avg: samples.reduce((sum, value) => sum + value, 0) / samples.length, p95: percentile(samples, .95)};
}

/**
 * Debug-only CPU/GPU frame timing. GPU timestamps are sampled asynchronously
 * and only use WebGL2's EXT_disjoint_timer_query_webgl2 extension.
 */
export function createFrameProfiler(gl: unknown, options: FrameProfilerOptions = {}) {
  const context = gl as TimerGL;
  const now = options.now ?? (() => performance.now());
  const sampleEvery = Math.max(1, Math.floor(options.sampleEveryFrames ?? 12));
  const maxSamples = Math.max(1, Math.floor(options.maxSamples ?? 240));
  const cpuUpdate: number[] = [], cpuSubmit: number[] = [], gpu: number[] = [];
  const extension = typeof context?.getExtension === 'function'
    ? context.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  let pending: Query | undefined;
  let queryActive = false;
  let frame = 0, cpuStart = 0, renderStart = 0, frameStarted = false, renderStarted = false, disposed = false, contextLost = false;
  let gpuStarted = 0, gpuCompleted = 0, gpuDisjoint = 0, gpuErrors = 0, gpuMaxPendingFrames = 0;

  const push = (target: number[], value: number) => {
    if (!Number.isFinite(value) || value < 0) return;
    target.push(value);
    if (target.length > maxSamples) target.shift();
  };
  const releasePending = (endActive = false) => {
    if (!pending) return;
    if (endActive && queryActive && extension && !contextLost) {
      try { context.endQuery(extension.TIME_ELAPSED_EXT); } catch { /* context loss can invalidate the active query */ }
    }
    queryActive = false;
    try { context.deleteQuery(pending.query); } catch { /* context loss can invalidate query handles */ }
    pending = undefined;
  };
  const markError = () => { gpuErrors += 1; };
  const pollGpu = () => {
    if (!pending || disposed || contextLost || !extension) return;
    gpuMaxPendingFrames = Math.max(gpuMaxPendingFrames, frame - pending.frame);
    try {
      if (context.getParameter(extension.GPU_DISJOINT_EXT)) { gpuDisjoint += 1; releasePending(); return; }
      if (!context.getQueryParameter(pending.query, context.QUERY_RESULT_AVAILABLE)) return;
      const nanoseconds = Number(context.getQueryParameter(pending.query, context.QUERY_RESULT));
      gpuCompleted += 1;
      releasePending();
      if (Number.isFinite(nanoseconds)) push(gpu, nanoseconds / 1e6);
    } catch { markError(); releasePending(); }
  };
  const beginFrame = () => {
    if (disposed || contextLost) return;
    pollGpu();
    frame += 1;
    cpuStart = now();
    frameStarted = true;
  };
  const beforeRender = () => {
    if (disposed || contextLost) return;
    const timestamp = now();
    if (frameStarted) push(cpuUpdate, timestamp - cpuStart);
    renderStart = timestamp;
    renderStarted = true;
    if (!extension || pending || frame % sampleEvery !== 0 || typeof context.createQuery !== 'function') return;
    let query: unknown = null;
    try {
      query = context.createQuery();
      if (query == null) { markError(); return; }
      context.beginQuery(extension.TIME_ELAPSED_EXT, query);
      pending = {query, frame};
      queryActive = true;
      gpuStarted += 1;
    } catch { markError(); if (query != null) { try { context.deleteQuery(query); } catch { /* ignored */ } } }
  };
  const afterRender = () => {
    if (disposed || contextLost) return;
    if (renderStarted) push(cpuSubmit, now() - renderStart);
    if (pending?.frame === frame && extension) {
      try { context.endQuery(extension.TIME_ELAPSED_EXT); queryActive = false; } catch { markError(); releasePending(); }
    }
    pollGpu();
  };
  const snapshot = (): FrameProfilerSnapshot => {
    pollGpu();
    const update = aggregate(cpuUpdate), submit = aggregate(cpuSubmit), gpuStats = aggregate(gpu);
    const gpuMaxMs = gpu.length ? Math.max(...gpu) : 0;
    return {frames: frame, cpuUpdateAvgMs: update.avg, cpuUpdateP95Ms: update.p95, cpuSubmitAvgMs: submit.avg, cpuSubmitP95Ms: submit.p95, cpuWindowFrames: cpuUpdate.length, gpuSupported: !!extension && !contextLost, gpuStarted, gpuCompleted, gpuDisjoint, gpuErrors, gpuMaxPendingFrames, gpuSamples: gpu.length, gpuMaxMs, gpuPending: !!pending, gpuWindowSamples: gpu.length, gpuAvgMs: gpuStats.avg, gpuP95Ms: gpuStats.p95};
  };
  const reset = () => {
    if (disposed) return;
    releasePending(true);
    cpuUpdate.length = 0; cpuSubmit.length = 0; gpu.length = 0;
    frame = 0; cpuStart = 0; renderStart = 0; frameStarted = false; renderStarted = false;
    gpuStarted = 0; gpuCompleted = 0; gpuDisjoint = 0; gpuErrors = 0; gpuMaxPendingFrames = 0;
  };
  const contextLostHandler = () => { contextLost = true; releasePending(); };
  return {
    beginFrame, beforeRender, afterRender, snapshot, reset,
    contextLost: contextLostHandler,
    dispose() { if (disposed) return; disposed = true; releasePending(true); },
  };
}

export type FrameProfiler = ReturnType<typeof createFrameProfiler>;
