import {BASIN_CHART_EXTENT as extent, CANOPY_SPRINGS, springDistance, terrainHeight} from "../../world/adventure/terrain";
import {TRAIL_ROUTES, trailCurve} from "../../world/adventure/stone-trails";

// The chart is engraved once at build time. Its coordinates are world metres,
// with north at the top, so the HUD and the meridian can use different scales.
export const dynamic = "force-static";

const contourInterval = 0.48;
// Millimetre precision keeps the contour crossings on the steeper cliff faces.
const point = (x: number, z: number) => `${+x.toFixed(3)} ${+z.toFixed(3)}`;

function contourPaths() {
  const cells = Math.ceil(2 * extent / 1.5);
  const step = 2 * extent / cells;
  const n = cells + 1;
  const heights = Array.from({length: n}, (_, j) => Array.from({length: n}, (_, i) =>
    terrainHeight(i * step - extent, j * step - extent) - 0.025));
  const paths = new Map<number, string[]>();
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const x = i * step - extent, z = j * step - extent;
      const nw = heights[j][i], ne = heights[j][i + 1];
      const sw = heights[j + 1][i], se = heights[j + 1][i + 1];
      const first = Math.floor(Math.min(nw, ne, sw, se) / contourInterval) + 1;
      const last = Math.floor(Math.max(nw, ne, sw, se) / contourInterval);
      for (let level = first; level <= last; level++) {
        const h = level * contourInterval;
        const edges: string[] = [];
        if ((nw < h) !== (ne < h)) edges.push(point(x + step * (h - nw) / (ne - nw), z));
        if ((ne < h) !== (se < h)) edges.push(point(x + step, z + step * (h - ne) / (se - ne)));
        if ((sw < h) !== (se < h)) edges.push(point(x + step * (h - sw) / (se - sw), z + step));
        if ((nw < h) !== (sw < h)) edges.push(point(x, z + step * (h - nw) / (sw - nw)));
        // At a saddle the ground mesh joins the north-east and south-west
        // vertices. Isolate the two opposite corners on that diagonal's other side.
        if (edges.length === 4) edges.push(edges.shift()!);
        let segments = paths.get(level);
        if (!segments) paths.set(level, segments = []);
        for (let k = 0; k < edges.length; k += 2) segments.push(`M${edges[k]}L${edges[k + 1]}`);
      }
    }
  }
  return Array.from(paths, ([level, segments]) => {
    const major = level % 4 === 0;
    return `<path stroke="${major ? "#b7ba9b" : "#85988b"}" stroke-width="${major ? .34 : .2}" opacity="${major ? .72 : .56}" d="${segments.join("")}"/>`;
  }).join("");
}

function springPaths() {
  return CANOPY_SPRINGS.map(spring => {
    const shoreline = Array.from({length: 40}, (_, index) => {
      const angle = index / 40 * Math.PI * 2;
      const dx = Math.cos(angle) * spring.rx, dz = Math.sin(angle) * spring.rz;
      let wet = 0, dry = 1.18;
      for (let i = 0; i < 9; i++) {
        const radius = (wet + dry) * .5;
        const x = spring.x + dx * radius, z = spring.z + dz * radius;
        if (springDistance(x, z, spring) < 1.075 && terrainHeight(x, z) - .025 < spring.level) wet = radius;
        else dry = radius;
      }
      return (index ? "L" : "M") + point(spring.x + dx * wet, spring.z + dz * wet);
    });
    return `<path d="${shoreline.join("")}Z"/>`;
  }).join("");
}

export function GET() {
  const trails = TRAIL_ROUTES.map(route => trailCurve(route).getSpacedPoints(48)
    .map((p, index) => (index ? "L" : "M") + point(p.x, p.z)).join("")).join("");
  const body = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-extent} ${-extent} ${2 * extent} ${2 * extent}" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <g id="contours">${contourPaths()}</g>
    <g id="springs" fill="#315a5b" stroke="#83b8b0" stroke-width=".3" opacity=".91">${springPaths()}</g>
    <defs><path id="trails" d="${trails}"/></defs>
    <use href="#trails" stroke="#0d1513" stroke-width="1.15" opacity=".82"/>
    <use href="#trails" stroke="#dfbd82" stroke-width=".43" opacity=".95"/>
  </svg>`;
  return new Response(body, {headers: {"Content-Type": "image/svg+xml; charset=utf-8"}});
}
