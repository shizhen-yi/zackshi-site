import type {LandscapeBuffers} from './landscape-buffers';
import {requestSceneWorker} from './worker-request';

const RECOVERY_DOWNLOAD_LIMIT_MS = 12_000;

/** Generate scenery alongside the engine download. */
export async function prepareLandscape(compact: boolean, signal: AbortSignal) {
  const prepared = await requestSceneWorker<LandscapeBuffers>(
    () => new Worker(new URL('./landscape.worker.ts', import.meta.url), {type: 'module', name: 'basin-survey'}),
    compact, signal,
  );
  if (prepared || signal.aborted || typeof DecompressionStream !== 'function') return prepared;
  let recoveryWorkerAvailable = false;
  const recovery = await requestSceneWorker<LandscapeBuffers | null>(() => {
    const worker = new Worker(new URL('./landscape-recovery.worker.ts', import.meta.url),
      {type: 'module', name: 'basin-snapshot'});
    recoveryWorkerAvailable = true;
    worker.addEventListener('error', () => { recoveryWorkerAvailable = false; }, {once: true});
    return worker;
  }, compact, signal, RECOVERY_DOWNLOAD_LIMIT_MS);
  if (signal.aborted || (recoveryWorkerAvailable && recovery !== null)) return recovery ?? undefined;

  // Keep the prebuilt path when the Worker cannot start or lacks gzip support.
  try {
    const recoverySignal = AbortSignal.any([signal, AbortSignal.timeout(RECOVERY_DOWNLOAD_LIMIT_MS)]);
    const {loadLandscapeSnapshot} = await import('./load-landscape-snapshot');
    return (await loadLandscapeSnapshot(compact, recoverySignal)).landscape;
  } catch {
    // Keep the original generator available when both independent sources fail.
    return undefined;
  }
}
