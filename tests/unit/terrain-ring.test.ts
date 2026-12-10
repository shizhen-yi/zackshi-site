import { describe, expect, test } from "vitest";
import { buildTerrainRing } from "../../world/scenes/terrain-ring";

const STRIDE = 10;

function triangles(data: Float32Array) {
  const result: number[][][] = [];
  for (let i = 0; i < data.length; i += STRIDE * 3) {
    result.push([0, 1, 2].map((vertex) => Array.from(data.slice(i + vertex * STRIDE, i + vertex * STRIDE + 3))));
  }
  return result;
}

function pointKey(point: readonly number[]) {
  return point.map((value) => value.toFixed(5)).join(",");
}

function edgeKey(a: readonly number[], b: readonly number[]) {
  const first = pointKey(a);
  const second = pointKey(b);
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

const height = (x: number, z: number) =>
  0.08 * Math.sin(x * 0.07) + 0.06 * Math.cos(z * 0.05) + 0.02 * Math.sin((x + z) * 0.03);

describe("continuous terrain annulus", () => {
  for (const resolution of [256, 384]) {
    test(`${resolution} resolution matches the central mesh perimeter`, () => {
      const data = buildTerrainRing(height, resolution);
      const perimeter = resolution * 4;
      const firstLayer = triangles(data).slice(0, perimeter * 2);
      const boundary: number[][] = [];

      for (const triangle of firstLayer) {
        for (const point of triangle) {
          if (Math.abs(point[0]) <= 100.0001 || Math.abs(point[2] - 45) <= 0.0001 || Math.abs(point[2] + 160) <= 0.0001) {
            const onBoundary =
              Math.abs(Math.abs(point[0]) - 100) <= 0.0001 ||
              Math.abs(point[2] - 45) <= 0.0001 ||
              Math.abs(point[2] + 160) <= 0.0001;
            if (onBoundary && !boundary.some((candidate) => Math.hypot(candidate[0] - point[0], candidate[2] - point[2]) < 1e-4)) boundary.push(point);
          }
        }
      }

      const expected: number[][] = [];
      for (let side = 0; side < 4; side++) {
        for (let i = 0; i < resolution; i++) {
          const t = i / resolution;
          const x = side === 0 ? -100 + 200 * t : side === 1 ? 100 : side === 2 ? 100 - 200 * t : -100;
          const z = side === 0 ? 45 : side === 1 ? 45 - 205 * t : side === 2 ? -160 : -160 + 205 * t;
          expected.push([x, height(x, z) - 0.025, z]);
        }
      }
      expect(boundary).toHaveLength(expected.length);
      for (const [x, y, z] of expected) {
        const actual = boundary.find((point) => Math.hypot(point[0] - x, point[2] - z) < 1e-4);
        expect(actual).toBeDefined();
        expect(Math.abs((actual as number[])[1] - y)).toBeLessThan(1e-4);
      }
    });

    test(`${resolution} resolution has a manifold triangulation and upward winding`, () => {
      const data = buildTerrainRing(height, resolution);
      const edgeCounts = new Map<string, number>();
      const trianglesForMesh = triangles(data);
      const invalidCoordinates: number[] = [];
      const degenerateTriangles: number[] = [];
      const downwardTriangles: number[] = [];
      for (const [triangleIndex, [a, b, c]] of trianglesForMesh.entries()) {
        if (![...a, ...b, ...c].every(Number.isFinite)) invalidCoordinates.push(triangleIndex);
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
        if (!(Math.hypot(...cross) > 1e-8)) degenerateTriangles.push(triangleIndex);
        if (!(cross[1] > 0)) downwardTriangles.push(triangleIndex);
        for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
          const key = edgeKey(from, to);
          edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
        }
      }

      // Check every triangle, but avoid creating hundreds of thousands of
      // assertion objects while the graphics acceptance run is active.
      expect(invalidCoordinates).toEqual([]);
      expect(degenerateTriangles).toEqual([]);
      expect(downwardTriangles).toEqual([]);
      const boundaryEdges = [...edgeCounts.values()].filter((count) => count === 1);
      expect(boundaryEdges).toHaveLength(resolution * 8);
      expect([...edgeCounts.values()].every((count) => count === 1 || count === 2)).toBe(true);
      expect([...edgeCounts.values()].filter((count) => count === 2)).toHaveLength(edgeCounts.size - resolution * 8);
    });
  }
});
