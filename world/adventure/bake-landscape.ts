import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {buildPreparedLandscape} from './build-prepared-landscape';
import {landscapeFormation, prologueParticleCount} from './formation';
import {packLandscape} from './landscape-buffers';
import {encodeLandscapeSnapshot} from './landscape-snapshot';

// A recovery asset can exceed the hosting limit for prerendered route bodies.
const prepared = buildPreparedLandscape(false);
const {positions: targets, summit, surfaceLight} = landscapeFormation(
  prepared.basin, prepared.mountain, prepared.skyGardens, prologueParticleCount(true),
);
const bytes = encodeLandscapeSnapshot({
  desktop: packLandscape(prepared).data,
  compact: {targets, summit, surfaceLight},
});
writeFileSync('public/adventure-landscape.bin', gzipSync(bytes));
