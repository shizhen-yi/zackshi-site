/** These static files store gzip bytes independently of HTTP content encoding. */
export async function fetchGzip(url: string, signal?: AbortSignal) {
  const response = await fetch(url, {signal});
  if (!response.ok || !response.body) throw new Error('Missing compressed data: ' + url);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
