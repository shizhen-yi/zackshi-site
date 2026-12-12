import {fetchGzip} from './fetch-gzip';
import {decodeLandscapeSnapshot} from './landscape-snapshot';

export async function loadLandscapeSnapshot(compact: boolean, signal?: AbortSignal) {
  const storage = await fetchGzip('/adventure-landscape.bin', signal);
  const {desktop, compact: formation} = decodeLandscapeSnapshot(storage);
  const landscape = compact ? {...desktop, ...formation, drawTileBounds: undefined} : desktop;
  return {landscape, storage};
}
