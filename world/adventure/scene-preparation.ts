export type ScenePreparationOptions<T> = {
  compile: () => Promise<unknown>;
  resources: () => readonly T[];
  upload: (resource: T) => void;
  bake: () => void | Promise<void>;
  signal: AbortSignal;
  nextFrame: () => Promise<void>;
  onProgress?: (fraction: number) => void;
  onStage?: (stage: ScenePreparationStage) => void;
  now?: () => number;
};

export type ScenePreparationStage = 'frame' | 'compile' | 'upload' | 'bake' | 'done';

const UPLOAD_BUDGET_MS = 4;

function abortError(signal: AbortSignal) {
  if (signal.reason instanceof Error) return signal.reason;
  return new DOMException('Scene preparation aborted', 'AbortError');
}

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw abortError(signal);
}

/**
 * Orders the CPU/GPU preparation boundary without knowing anything about the
 * renderer. The caller owns cancellation, resource lifetime, and frame
 * scheduling; this function only guarantees that upload and bake never happen
 * after an observed abort.
 */
export async function prepareScene<T>(options: ScenePreparationOptions<T>): Promise<void> {
  const {compile, resources, upload, bake, signal, nextFrame, onProgress, onStage} = options;
  const now = options.now ?? (() => performance.now());

  onStage?.('frame');
  await nextFrame();
  checkAbort(signal);

  onStage?.('compile');
  // Compilation itself is deliberately not raced against abort: the caller
  // may need its settled result before safely disposing renderer resources.
  await compile();
  checkAbort(signal);

  const uploads = [...new Set(resources())];
  let uploaded = 0;
  while (uploaded < uploads.length) {
    checkAbort(signal);
    onStage?.('upload');
    const frameStart = now();
    let uploadedThisFrame = 0;
    do {
      checkAbort(signal);
      upload(uploads[uploaded]);
      uploaded += 1;
      uploadedThisFrame += 1;
      onProgress?.(uploaded / uploads.length);
    } while (uploaded < uploads.length && (now() - frameStart < UPLOAD_BUDGET_MS || uploadedThisFrame === 0));
    if (uploaded < uploads.length) {
      await nextFrame();
      checkAbort(signal);
    }
  }

  await nextFrame();
  checkAbort(signal);
  onStage?.('bake');
  await bake();
  checkAbort(signal);
  onStage?.('done');
}
