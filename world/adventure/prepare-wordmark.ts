import type {WordmarkBuffers} from './wordmark';
import {requestSceneWorker} from './worker-request';

export function prepareWordmark(count: number, signal: AbortSignal) {
  // A slow worker cannot hold the first gesture behind the painted title.
  return requestSceneWorker<WordmarkBuffers>(
    () => new Worker(new URL('./wordmark.worker.ts', import.meta.url), {type: 'module', name: 'title-wordmark'}),
    count, signal, 650,
  );
}
