import {TRAIL_ROUTES, trailCurve} from "./stone-trails";
import type {TrailPoint} from "./trail-navigation";

// Sample the actual paving on the server. Preserve every exact junction and
// send only planar coordinates to the HUD, keeping Three out of its bundle.
export const surveyedTrails: TrailPoint[][] = TRAIL_ROUTES.map(route => {
  const curve = trailCurve(route);
  const samples: TrailPoint[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const [x, z] = route[i], [nx, nz] = route[i + 1];
    samples.push([x, z]);
    const steps = Math.ceil(Math.hypot(nx - x, nz - z) / 1.25);
    for (let j = 1; j < steps; j++) {
      const p = curve.getPoint((i + j / steps) / (route.length - 1));
      samples.push([Number(p.x.toFixed(2)), Number(p.z.toFixed(2))]);
    }
  }
  samples.push(route[route.length - 1]);
  return samples;
});
