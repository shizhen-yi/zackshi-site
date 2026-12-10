/** Give title input and animation a frame between building groups of valley meshes. */
export async function runDetailStages(
  stages: readonly (() => void)[],
  signal: AbortSignal,
  nextFrame: (signal: AbortSignal) => Promise<void> = constructionFrame,
) {
  for (const build of stages) {
    if (signal.aborted) return;
    await nextFrame(signal);
    if (signal.aborted) return;
    build();
  }
}

function constructionFrame(signal: AbortSignal): Promise<void> {
  if (typeof requestAnimationFrame === 'undefined' || signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const frame = requestAnimationFrame(finish);
    signal.addEventListener('abort', cancel, {once: true});

    function finish() {
      signal.removeEventListener('abort', cancel);
      resolve();
    }
    function cancel() {
      cancelAnimationFrame(frame);
      finish();
    }
  });
}
