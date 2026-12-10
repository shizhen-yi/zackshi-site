import type * as THREE from 'three';

const COMPLETION_STATUS_KHR = 0x91B1;

export type CompileSceneOptions = {
  renderer: Pick<THREE.WebGLRenderer, 'compile' | 'getContext' | 'info'>;
  scene: THREE.Object3D;
  targetScene?: THREE.Scene;
  camera: THREE.Camera;
  signal: AbortSignal;
  /** Abort source driven by the canvas webglcontextlost handler. */
  contextLost?: AbortSignal;
  /** Optional cap for startup programs. The normal render path can take over. */
  timeoutMs?: number;
  /** Primarily useful for deterministic unit tests; production uses 10ms. */
  pollIntervalMs?: number;
};

type R184ProgramInfo = {program?: unknown};

function namedError(name: string, message: string) {
  const error = new Error(message);
  error.name = name;
  return error;
}

function abortError(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : namedError('AbortError', 'Scene compilation aborted');
}

/**
 * Starts Three's synchronous public compile and, when available, waits for
 * KHR_parallel_shader_compile without touching renderer.properties or
 * material currentProgram state.
 *
 * Three r184 exposes `renderer.info.programs` publicly, but its array elements
 * are the internal WebGLProgram implementation and their native `.program`
 * field is not a general Three API guarantee. This adapter is intentionally
 * pinned to r184 and must be revalidated on a Three upgrade.
 */
export function compileScene(options: CompileSceneOptions): Promise<void> {
  const {renderer, scene, targetScene, camera, signal, contextLost} = options;
  const gl = renderer.getContext() as {
    getExtension?: (name: string) => unknown;
    getProgramParameter?: (program: unknown, parameter: number) => unknown;
  };
  const extension = gl.getExtension?.('KHR_parallel_shader_compile');
  const interval = Math.max(0, Math.floor(options.pollIntervalMs ?? 10));
  const deadline = options.timeoutMs === undefined ? Infinity : performance.now() + options.timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      contextLost?.removeEventListener('abort', onContextLost);
    };
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error === undefined) resolve(); else reject(error);
    };
    const onAbort = () => finish(abortError(signal));
    const onContextLost = () => finish(namedError('ContextLostError', 'WebGL context lost during scene compilation'));

    if (signal.aborted) { onAbort(); return; }
    if (contextLost?.aborted) { onContextLost(); return; }
    signal.addEventListener('abort', onAbort, {once: true});
    contextLost?.addEventListener('abort', onContextLost, {once: true});

    try {
      renderer.compile(scene, camera, targetScene);
    } catch (error) {
      finish(error);
      return;
    }

    // Without KHR_parallel_shader_compile, compile() has completed its only
    // available synchronous step. Resolving here is honest: the first real
    // render may still block while the driver finishes shader compilation.
    if (!extension) { finish(); return; }
    const programs = renderer.info.programs as unknown;
    if (!Array.isArray(programs) || programs.length === 0) { finish(); return; }
    const handles = programs.map((entry: R184ProgramInfo) => entry?.program).filter(Boolean);
    if (handles.length !== programs.length || typeof gl.getProgramParameter !== 'function') {
      finish(namedError('CompileSceneUnavailableError', 'Three r184 program handles are unavailable'));
      return;
    }
    const poll = () => {
      if (settled) return;
      try {
        if (handles.every(handle => Boolean(gl.getProgramParameter!(handle, COMPLETION_STATUS_KHR)))) {
          finish();
          return;
        }
      } catch (error) {
        finish(error);
        return;
      }
      if (performance.now() >= deadline) {
        finish(namedError('TimeoutError', 'Shader preparation exceeded its wait budget'));
        return;
      }
      timer = setTimeout(poll, interval);
    };
    poll();
  });
}
