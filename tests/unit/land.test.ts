import {describe, expect, test} from "vitest";
import {LANDMARK_ANCHORS, fillTerrainRows, height, heightAtLandmark, heightWorld, makeTerrain} from "../../world/scenes/land";
import {railPose} from "../../world/core/rail";

describe("continuous unknown-land terrain", () => {
  test("places three authored local features at distinct rail anchors", () => {
    const anchors = Object.values(LANDMARK_ANCHORS);
    expect(anchors).toHaveLength(3);
    expect(Math.hypot(anchors[0].x - anchors[1].x, anchors[0].z - anchors[1].z)).toBeGreaterThan(12);
    expect(Math.hypot(anchors[1].x - anchors[2].x, anchors[1].z - anchors[2].z)).toBeGreaterThan(12);
  });

  test("keeps each landmark's local relief observably different from its base", () => {
    for (const id of ["painbomber", "zhiji", "virtualpad"] as const) {
      const anchor = LANDMARK_ANCHORS[id];
      const base = height(anchor.x, anchor.z);
      const local = heightAtLandmark(anchor.x, anchor.z, id);
      expect(Math.abs(local - base)).toBeGreaterThan(2);
    }
  });

  test("generates finite shared terrain and keeps neighboring samples continuous", () => {
    const terrain = makeTerrain(32, 24, "ridges", true);
    expect(terrain).toHaveLength(32 * 24 * 4);
    expect([...terrain].every(Number.isFinite)).toBe(true);
    for (let i = 0; i < terrain.length; i += 4) expect(Math.abs(terrain[i + 1])).toBeLessThan(80);
    const left = heightWorld(-20, -50), right = heightWorld(-19.5, -50);
    expect(Math.abs(right - left)).toBeLessThan(12);
  });

  test("fills the same coordinate domain in resumable row chunks", () => {
    const width = 12, rows = 10;
    const complete = makeTerrain(width, rows, "terraces");
    const chunked = new Float32Array(width * rows * 4);
    fillTerrainRows(chunked, width, rows, 0, 4, "terraces", true);
    fillTerrainRows(chunked, width, rows, 4, rows, "terraces", true);
    expect(Array.from(chunked)).toEqual(Array.from(complete));
  });

  test("keeps the authored rail camera above the generated world", () => {
    const camera = (t: number, lookX: number, lookY: number) => {
      const pose = railPose(t, {x: lookX, y: lookY});
      const eye: [number, number, number] = [pose.eye[0] * .34 - 10, 14.5 + (pose.eye[1] - 8) * .22 + lookY * .9, pose.eye[2] * .36 - 46];
      return eye;
    };
    let minimum = Infinity, worst = "";
    for (let sample = 0; sample < 2000; sample++) {
      for (const lookX of [-1, 0, 1]) for (const lookY of [-1, 0, 1]) {
        const eye = camera(sample / 2000, lookX, lookY);
        const clearance = eye[1] - heightWorld(eye[0], eye[2]);
        if (clearance < minimum) {minimum = clearance; worst = `${sample}:${lookX}:${lookY}`;}
      }
    }
    console.log(`terrain camera clearance minimum=${minimum.toFixed(3)}m sample=${worst}`);
    expect(minimum).toBeGreaterThanOrEqual(2.5);
  });

  test("measures the full desktop terrain generation", () => {
    const started = performance.now();
    const terrain = makeTerrain(512, 1024, "ridges", true);
    const elapsed = performance.now() - started;
    const heights = [
      LANDMARK_ANCHORS.painbomber,
      LANDMARK_ANCHORS.zhiji,
      LANDMARK_ANCHORS.virtualpad,
    ].map(anchor => heightWorld(anchor.x, anchor.z));
    const a = Object.values(LANDMARK_ANCHORS);
    const distances = [
      Math.hypot(a[0].x - a[1].x, a[0].z - a[1].z),
      Math.hypot(a[1].x - a[2].x, a[1].z - a[2].z),
      Math.hypot(a[2].x - a[0].x, a[2].z - a[0].z),
    ];
    console.log(`terrain 512x1024 generation=${elapsed.toFixed(1)}ms landmarkHeights=${heights.map(value => value.toFixed(2)).join(",")} distances=${distances.map(value => value.toFixed(1)).join(",")}`);
    expect(terrain).toHaveLength(512 * 1024 * 4);
    expect(heights.every(Number.isFinite)).toBe(true);
    expect(elapsed).toBeLessThan(3000);
  });
});
