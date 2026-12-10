import {buildPreparedLandscape} from './build-prepared-landscape';
import {packLandscape} from './landscape-buffers';

self.onmessage = ({data: compact}: MessageEvent<boolean>) => {
  const {data, transfer} = packLandscape(buildPreparedLandscape(compact));
  self.postMessage(data, {transfer});
};
