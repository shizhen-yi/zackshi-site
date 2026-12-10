import {describe, expect, it} from "vitest";
import {GET} from "../../app/basin-chart.svg/route";
import {TRAIL_ROUTES} from "../../world/adventure/stone-trails";
import {BASIN_CHART_EXTENT as extent, CANOPY_SPRINGS, springDistance, terrainHeight} from "../../world/adventure/terrain";

describe("engraved basin chart", () => {
  it("puts each paved route at its actual start and end coordinates", async () => {
    const response = GET();
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await response.text();
    expect(svg).toContain(`viewBox="${-extent} ${-extent} ${extent*2} ${extent*2}"`);
    const routePaths = svg.match(/id="trails" d="([^"]+)"/)?.[1].split("M").slice(1);
    expect(routePaths).toHaveLength(TRAIL_ROUTES.length);
    TRAIL_ROUTES.forEach((route, index) => {
      const vertices = routePaths![index].split("L");
      expect(vertices[0]).toBe(route[0].join(" "));
      expect(vertices.at(-1)).toBe(route.at(-1)!.join(" "));
    });
  });

  it("places contour crossings on constant-height lines of the terrain", async () => {
    const svg = await GET().text();
    const relief = svg.match(/<g id="contours">([^<]*(?:<path[^>]+\/>)+)<\/g>/)?.[1] ?? "";
    const levels = new Set<number>();
    let greatestError = 0;
    for (const path of relief.matchAll(/d="([^"]+)"/g)) {
      const elevations: number[] = [];
      for (const vertex of path[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
        const x = Number(vertex[1]), z = Number(vertex[2]);
        const step = 1.5;
        const x0 = Math.floor((x + extent) / step) * step - extent;
        const z0 = Math.floor((z + extent) / step) * step - extent;
        // Crossings lie on a cell edge. Reconstruct its linear height independently.
        const tx = (x - x0) / step, tz = (z - z0) / step;
        const h0 = terrainHeight(x0, z0);
        elevations.push(h0 + tx*(terrainHeight(x0+step,z0)-h0) + tz*(terrainHeight(x0,z0+step)-h0) - .025);
      }
      if (!elevations.length) continue;
      const level = Math.round(elevations[0] / .48);
      levels.add(level);
      for (const height of elevations) greatestError = Math.max(greatestError, Math.abs(height - level * .48));
    }
    expect(levels.size).toBeGreaterThan(8);
    expect(greatestError).toBeLessThan(.015);
  });

  it("draws a shoreline at the playable waterline of every spring", async () => {
    const svg = await GET().text();
    const springs = svg.match(/<g id="springs"[^>]*>(.*?)<\/g>/)?.[1] ?? "";
    const paths = [...springs.matchAll(/<path d="([^"]+)Z"\/>/g)];
    expect(paths).toHaveLength(CANOPY_SPRINGS.length);
    for (const [index, path] of paths.entries()) {
      const spring = CANOPY_SPRINGS[index];
      const vertices = [...path[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)];
      expect(vertices).toHaveLength(40);
      for (const [, px, pz] of vertices) {
        const x = Number(px), z = Number(pz);
        const depth = spring.level - (terrainHeight(x, z) - .025);
        const bank = 1.075 - springDistance(x, z, spring);
        expect(Math.min(depth, bank)).toBeCloseTo(0, 1);
      }
    }
  });
});
