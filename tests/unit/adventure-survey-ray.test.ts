import {describe, expect, it} from 'vitest';
import {intersectSurveyTerrain} from '../../world/adventure/survey-ray';

describe('survey terrain ray', () => {
  it('finds the exact crossing on a flat plane', () => {
    const hit = intersectSurveyTerrain({x: 0, y: 10, z: 0}, {x: 0, y: -2, z: 0}, () => 4);
    expect(hit).toBeDefined();
    expect(hit!.distance).toBeCloseTo(6, 3);
    expect(hit!.y).toBeCloseTo(4, 3);
    expect(hit!.x).toBe(0);
  });

  it('refines a sloped crossing and returns the first ridge hit', () => {
    const slope = (x: number) => x * .5;
    const hit = intersectSurveyTerrain({x: 0, y: 8, z: 0}, {x: 1, y: -.2, z: 0}, slope);
    expect(hit).toBeDefined();
    expect(hit!.x).toBeCloseTo(11.43, 2);
    expect(hit!.y).toBeCloseTo(slope(hit!.x), 2);

    const ridge = (x: number) => x >= 3 ? 6 : 0;
    const ridgeHit = intersectSurveyTerrain({x: 0, y: 2, z: 0}, {x: 1, y: 0, z: 0}, ridge);
    expect(ridgeHit).toBeDefined();
    expect(ridgeHit!.distance).toBeCloseTo(3, 2);
  });

  it('misses upward, parallel, and out-of-range rays', () => {
    const plane = () => 0;
    expect(intersectSurveyTerrain({x: 0, y: 2, z: 0}, {x: 0, y: 1, z: 0}, plane)).toBeUndefined();
    expect(intersectSurveyTerrain({x: 0, y: 2, z: 0}, {x: 1, y: 0, z: 0}, plane)).toBeUndefined();
    expect(intersectSurveyTerrain({x: 0, y: 2, z: 0}, {x: 0, y: -1, z: 0}, plane, {maxDistance: 1})).toBeUndefined();
  });

  it('normalizes non-unit directions and rejects invalid inputs', () => {
    const hit = intersectSurveyTerrain({x: 0, y: 5, z: 0}, {x: 0, y: -10, z: 0}, () => 0);
    expect(hit!.distance).toBeCloseTo(5, 3);
    expect(intersectSurveyTerrain({x: 0, y: 1, z: 0}, {x: 0, y: 0, z: 0}, () => 0)).toBeUndefined();
    expect(intersectSurveyTerrain({x: NaN, y: 1, z: 0}, {x: 0, y: -1, z: 0}, () => 0)).toBeUndefined();
    expect(intersectSurveyTerrain({x: 0, y: 1, z: 0}, {x: 0, y: -1, z: 0}, () => 0, {maxDistance: 0})).toBeUndefined();
  });

  it('returns no false point for underground starts or non-finite terrain', () => {
    expect(intersectSurveyTerrain({x: 0, y: -1, z: 0}, {x: 0, y: 1, z: 0}, () => 0)).toBeUndefined();
    expect(intersectSurveyTerrain({x: 0, y: 5, z: 0}, {x: 0, y: -1, z: 0}, () => Number.NaN)).toBeUndefined();
    const hit = intersectSurveyTerrain({x: 0, y: 5, z: 0}, {x: 1, y: -1, z: 0}, (x) => x > 1 && x < 2 ? Number.NaN : 0, {maxDistance: 4});
    expect(hit === undefined || Number.isFinite(hit.distance)).toBe(true);
  });
});
