import {loadLandscapeSnapshot} from './load-landscape-snapshot';

self.onmessage = async ({data: compact}: MessageEvent<boolean>) => {
  if (typeof DecompressionStream !== 'function') {
    self.postMessage(null);
    return;
  }
  try {
    const result = await loadLandscapeSnapshot(compact);
    self.postMessage(result.landscape, {transfer: [result.storage]});
  } catch {
    self.postMessage(undefined);
  }
};
