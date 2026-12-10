import {buildWordmarkBuffers} from './wordmark';

self.onmessage = ({data: count}: MessageEvent<number>) => {
  const buffers = buildWordmarkBuffers(count, true);
  const {names, portraits, engraving, seeds} = buffers;
  self.postMessage(buffers, {transfer: [names.buffer, portraits.buffer, engraving.buffer, seeds.buffer]});
};
