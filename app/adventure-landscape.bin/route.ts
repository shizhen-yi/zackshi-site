import {gzipSync} from 'node:zlib';
import {buildPreparedLandscape} from '@/world/adventure/build-prepared-landscape';
import {landscapeFormation, prologueParticleCount} from '@/world/adventure/formation';
import {packLandscape} from '@/world/adventure/landscape-buffers';
import {encodeLandscapeSnapshot} from '@/world/adventure/landscape-snapshot';

export const dynamic = 'force-static';

export function GET() {
  const prepared = buildPreparedLandscape(false);
  const {positions: targets, summit, surfaceLight} = landscapeFormation(
    prepared.basin, prepared.mountain, prepared.skyGardens, prologueParticleCount(true),
  );
  const bytes = encodeLandscapeSnapshot({
    desktop: packLandscape(prepared).data,
    compact: {targets, summit, surfaceLight},
  });
  return new Response(Uint8Array.from(gzipSync(bytes)), {
    headers: {'Content-Type': 'application/gzip'},
  });
}
