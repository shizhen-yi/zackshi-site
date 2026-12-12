import {prepareAlienVegetation} from './alien-biome';
import {buildBasinGrid} from './basin-geometry';
import {createBasinHeightSampler} from './basin-height';
import {collectSurfaceBuffers, packVegetation} from './landscape-buffers';

self.onmessage = () => {
  // Only the height grid is needed to root the plants on the same triangles.
  const height = createBasinHeightSampler(buildBasinGrid());
  const vegetation = packVegetation(prepareAlienVegetation(height));
  const transfer = new Set<ArrayBuffer>();
  collectSurfaceBuffers(vegetation.patches.map(patch => patch.geometry), transfer);
  self.postMessage(vegetation, {transfer: [...transfer]});
};
