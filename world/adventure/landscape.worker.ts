import {buildPreparedLandscape} from './build-prepared-landscape';
import {packLandscape} from './landscape-buffers';

self.onmessage = ({data: mode}: MessageEvent<boolean | 'terrain'>) => {
  const compact = mode === true;
  const includeVegetation = mode !== 'terrain';
  const {data, transfer} = packLandscape(buildPreparedLandscape(compact, includeVegetation));
  self.postMessage(data, {transfer});
};
