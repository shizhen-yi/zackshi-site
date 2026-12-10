import {describe, expect, it} from "vitest";
import {landmarkEcho} from "../../world/adventure/landmark-sound";

describe("landmark recording placement", () => {
  it("preserves the recording identity and bounded spatial gain", () => {
    const ids = ["painbomber", "zhiji", "virtualpad"] as const;
    const echoes = ids.map(id => landmarkEcho(id, {x: 0, z: 0}, {x: 2, z: 0}, {x: 1, z: 0}));
    expect(echoes.map(echo => echo.id)).toEqual(ids);
    for (const echo of echoes) {
      expect(echo.pan).toBeGreaterThanOrEqual(-1);
      expect(echo.pan).toBeLessThanOrEqual(1);
      expect(echo.level).toBeGreaterThan(0);
      expect(echo.level).toBeLessThanOrEqual(1);
    }
  });

  it("places the echo in the listener's right-vector space and attenuates with distance", () => {
    const right = landmarkEcho("zhiji", {x: 0, z: 0}, {x: 4, z: 0}, {x: 1, z: 0});
    const left = landmarkEcho("zhiji", {x: 0, z: 0}, {x: -4, z: 0}, {x: 1, z: 0});
    const far = landmarkEcho("zhiji", {x: 0, z: 0}, {x: 40, z: 0}, {x: 1, z: 0});
    expect(right.pan).toBeCloseTo(1);
    expect(left.pan).toBeCloseTo(-1);
    expect(far.level).toBeLessThan(right.level);
  });

  it("returns finite centered output for malformed vectors", () => {
    const echo = landmarkEcho("virtualpad", {x: NaN, z: Infinity}, {x: NaN, z: -Infinity}, {x: 0, z: 0});
    expect(echo.pan).toBe(0);
    expect(Number.isFinite(echo.level)).toBe(true);
    expect(echo.id).toBe("virtualpad");
  });
});
