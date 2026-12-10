export function requestSceneWorker<T>(create: () => Worker, input: unknown, signal: AbortSignal, timeoutMs = 5_000) {
  if (signal.aborted || typeof Worker === 'undefined' || typeof WebGL2RenderingContext === 'undefined') {
    return Promise.resolve(undefined);
  }
  return new Promise<T | undefined>(resolve => {
    let worker: Worker;
    try {
      worker = create();
    } catch {
      resolve(undefined);
      return;
    }
    let settled = false;
    const finish = (data?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      resolve(data);
    };
    const cancel = () => finish();
    // Let the caller use its in-thread fallback if the worker stalls.
    const timeout = setTimeout(cancel, timeoutMs);
    signal.addEventListener('abort', cancel, {once: true});
    worker.onmessage = (event: MessageEvent<T>) => finish(event.data);
    worker.onerror = event => { event.preventDefault(); cancel(); };
    worker.onmessageerror = cancel;
    try { worker.postMessage(input); } catch { cancel(); }
  });
}
