import {decodeLandscapeSnapshot} from './landscape-snapshot';

export async function loadLandscapeSnapshot(compact: boolean, signal?: AbortSignal) {
  const response = await fetch('/adventure-landscape.bin', {signal});
  if (!response.ok || !response.body) throw new Error('Landscape snapshot unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const storage = await new Response(stream).arrayBuffer();
  const {desktop, compact: formation} = decodeLandscapeSnapshot(storage);
  const landscape = compact ? {...desktop, ...formation, drawTileBounds: undefined} : desktop;
  return {landscape, storage};
}
