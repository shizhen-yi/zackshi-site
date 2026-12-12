import {prepareAlienVegetation} from './alien-biome';
import {buildBasinGrid} from './basin-geometry';
import {createBasinHeightSampler} from './basin-height';
import {packVegetation} from './landscape-buffers';

self.onmessage = () => {
  // Only the height grid is needed to root the plants on the same triangles.
  const height = createBasinHeightSampler(buildBasinGrid());
  const {data, transfer} = packVegetation(prepareAlienVegetation(height));
  self.postMessage(data, {transfer});
};
