export async function prepareOpeningTypeface(signal: AbortSignal) {
  const choice = new URLSearchParams(location.search).get('introFont');
  const font = choice === 'unbounded' ? 'sans' : 'serif';
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, {once: true});
  if (signal.aborted) abort();
  const timeout = setTimeout(abort, 12_000);
  try {
    const response = await fetch(`/fonts/atlas-forge-${font}.ttf`, {signal: request.signal});
    if (!response.ok) throw new Error(`Opening typeface returned HTTP ${response.status}`);
    return await response.arrayBuffer();
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
