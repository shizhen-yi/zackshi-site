import {prepareAlienVegetation} from './alien-biome';
import {buildBasinGeometry} from './basin-geometry';
import {prepareBasinRocks} from './basin-rock-geometry';
import {createBasinHeightSampler} from './basin-height';
import {buildMountainGeometry, MOUNTAIN_GRID} from './distant-mountains';
import {prepareGlassFanFerns} from './glass-fan-ferns';
import {prepareTerrainDrawStrips} from './terrain-draw-range';
import {prepareTerrainTileBounds} from './terrain-draw-tiles';
import {landscapeFormation, prologueParticleCount} from './formation';
import {prepareGrass} from './field-dressing';
import {prepareGroundMasks} from './ground-masks';
import {prepareSkyGardens} from './sky-gardens';
import {buildFoothillTreeGeometry} from './mountain-water';

export function buildPreparedLandscape(compact: boolean, includeVegetation = true) {
  const basin = buildBasinGeometry();
  const mountain = buildMountainGeometry();
  const skyGardens = prepareSkyGardens();
  const {positions: targets, summit, surfaceLight} = landscapeFormation(basin, mountain, skyGardens, prologueParticleCount(compact));
  const grass = prepareGrass();
  const groundMasks = prepareGroundMasks(grass.patches);
  const height = createBasinHeightSampler(basin);
  const vegetation = includeVegetation ? prepareAlienVegetation(height) : undefined;
  const ferns = prepareGlassFanFerns(height);
  const drawStrips = {
    basin:prepareTerrainDrawStrips(basin,basin.parameters.widthSegments,basin.parameters.heightSegments),
    mountain:prepareTerrainDrawStrips(mountain,MOUNTAIN_GRID,MOUNTAIN_GRID),
  };
  const drawTileBounds = compact ? undefined : {
    basin:prepareTerrainTileBounds(basin,basin.parameters.widthSegments,basin.parameters.heightSegments),
    mountain:prepareTerrainTileBounds(mountain,MOUNTAIN_GRID,MOUNTAIN_GRID),
  };
  const foothill = buildFoothillTreeGeometry();
  const rocks = prepareBasinRocks();
  return {basin, mountain, targets, summit, surfaceLight, grass, groundMasks, vegetation, skyGardens,
    foothill, rocks, ferns, drawStrips, drawTileBounds};
}
