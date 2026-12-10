import {railPose} from "../core/rail";

const latticeSize = 256;
export type LandVariant = "ridges" | "rift" | "terraces";
export type LandmarkTerrainId = "painbomber" | "zhiji" | "virtualpad";
export type LandmarkAnchor = {x: number; z: number; tangentX: number; tangentZ: number};
const gradients = new Float32Array(latticeSize * latticeSize * 2);
function gradientHash(x: number, z: number) {
  const n = Math.sin(x) * 43758.5453;
  const m = Math.sin(z) * 43758.5453;
  return [2 * (n - Math.floor(n)) - 1, 2 * (m - Math.floor(m)) - 1];
}
// The original five octaves repeatedly sample the same lattice corners. Tabulate
// the terrain's working area once so forming the half-million destinations is fast.
for (let z = -128; z < 128; z++) {
  for (let x = -128; x < 128; x++) {
    gradients.set(gradientHash(x * 127.1 + z * 311.7, x * 269.5 + z * 183.3), ((z+128)*256+x+128)*2);
  }
}
function gradientDot(x: number, z: number, dx: number, dz: number) {
  if (x < -128 || z < -128 || x > 127 || z > 127) {
    const [gx, gz] = gradientHash(x * 127.1 + z * 311.7, x * 269.5 + z * 183.3);
    return gx * dx + gz * dz;
  }
  const i = ((z+128) * latticeSize + x+128) * 2;
  return gradients[i]*dx + gradients[i+1]*dz;
}
function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), dx = x-ix, dz = z-iz;
  const u = dx*dx*(3-2*dx), v = dz*dz*(3-2*dz);
  const a = gradientDot(ix,iz,dx,dz), b = gradientDot(ix+1,iz,dx-1,dz);
  const c = gradientDot(ix,iz+1,dx,dz-1), d = gradientDot(ix+1,iz+1,dx-1,dz-1);
  return (a + (b-a)*u)*(1-v) + (c + (d-c)*u)*v;
}
/** Broad, rail-aligned folds for the long-ridge review candidate. */
function layeredRidges(x: number, z: number) {
  const along = x * .28 + z * .96, cross = x * .96 - z * .28;
  let field = 0, amplitude = 1, frequency = .014;
  for (let octave = 0; octave < 4; octave++) {
    const r = 1 - Math.abs(noise(along * frequency, cross * frequency * .46) * 1.35);
    field += amplitude * r * r;
    amplitude *= .44;
    frequency *= 1.92;
  }
  const longFold = Math.sin(along * .026 + Math.sin(cross * .018) * .8) * 3.2;
  const shoulder = Math.cos(cross * .031) * 1.7;
  return (field - .92) * 12 + longFold + shoulder;
}
/** A double-wall graben with a low, slowly undulating crossing floor. */
function deepFaultField(x: number, z: number) {
  const axis = x * .82 + z * .57 + Math.sin(z * .035) * 11;
  const cross = x * .57 - z * .82;
  const floor = Math.sin(axis * .025) * 1.7 + Math.cos(axis * .053) * .8;
  const wallL = Math.exp(-Math.pow((cross + 17) / 8, 2)) * (8.5 + Math.sin(axis * .045) * 1.5);
  const wallR = Math.exp(-Math.pow((cross - 17) / 8, 2)) * (10.5 + Math.cos(axis * .037) * 1.8);
  const lipL = Math.exp(-Math.pow((cross + 28) / 5, 2)) * 3.5;
  const lipR = Math.exp(-Math.pow((cross - 28) / 5, 2)) * 3.5;
  // Keep the walls legible but leave the authored low rail and ±1 look
  // offsets above the surface; the shared landmark relief supplies the close
  // architectural detail at each destination.
  return floor + wallL * .55 + wallR * .55 + lipL * .5 + lipR * .5 - Math.exp(-(cross * cross) / 90) * 5;
}
/** Three offset shelf-islands separated by deliberate low negative space. */
function islandTerraces(x: number, z: number) {
  const island = (cx: number, cz: number, scale: number) => {
    const dx = (x - cx) / scale, dz = (z - cz) / (scale * .72), r = Math.hypot(dx, dz);
    if (r > 1.25) return 0;
    const plateau = Math.max(0, 1 - Math.pow(r, 3));
    return Math.floor(Math.max(0, plateau * 5)) * 2.4 + plateau * 1.2;
  };
  const ridge = 1.5 * Math.sin(x * .06 + z * .015) + .8 * Math.cos(z * .035);
  return island(-35, 0, 34) + island(15, -66, 42) + island(43, -150, 36) + ridge - 3.8;
}
function railAnchor(t: number): LandmarkAnchor {
  // Keep these values in lockstep with star-stage's railCamera mapping. The
  // terrain module owns the shared coordinate contract so renderer callers do
  // not invent a second set of landmark positions.
  const pose = railPose(t, {x: 0, y: 0});
  const dx = pose.target[0] - pose.eye[0], dz = pose.target[2] - pose.eye[2];
  const length = Math.hypot(dx, dz) || 1;
  const eyeX = pose.eye[0] * .34 - 10, eyeZ = pose.eye[2] * .36 - 46;
  return {x: eyeX + dx / length * 45 * .81, z: eyeZ + dz / length * 45 * .81, tangentX: dx / length, tangentZ: dz / length};
}
export const LANDMARK_ANCHORS: Record<LandmarkTerrainId, LandmarkAnchor> = {
  painbomber: railAnchor(4 / 18),
  zhiji: railAnchor(9 / 18),
  virtualpad: railAnchor(14 / 18),
};
export function landmarkAnchor(id: LandmarkTerrainId): LandmarkAnchor {
  return LANDMARK_ANCHORS[id];
}
function landmarkRelief(x: number, z: number, id: LandmarkTerrainId): number {
  const a = LANDMARK_ANCHORS[id], dx = x - a.x, dz = z - a.z;
  const along = dx * a.tangentX + dz * a.tangentZ;
  const across = -dx * a.tangentZ + dz * a.tangentX;
  if (id === "painbomber") {
    const basin = Math.exp(-(dx * dx + dz * dz) / 520);
    const rim = Math.exp(-Math.pow((Math.hypot(dx, dz) - 14) / 3.8, 2));
    return basin * -8.5 + rim * 3.2;
  }
  if (id === "zhiji") {
    const footprint = Math.exp(-(dx * dx + dz * dz) / 760);
    // Keep the archive's stepped landform, but round and erode its risers.
    // A discontinuous floor produced saw-tooth cliffs at the mesh resolution.
    const course = Math.max(0, Math.min(6, (along + 20 + noise(across * .075, along * .04) * 2.4) / 6));
    const level = Math.floor(course), fraction = course - level;
    const ramp = Math.max(0, Math.min(1, (fraction - .55) / .45));
    const shelf = (level + ramp * ramp * (3 - 2 * ramp)) * 2.2;
    const edge = Math.exp(-Math.pow((Math.abs(across) - 12) / 2.8, 2)) * 2.6;
    return footprint * (shelf + edge - 4.5);
  }
  const canyon = Math.exp(-(across * across) / 22) * Math.exp(-(along * along) / 1250);
  const banks = Math.exp(-(across * across) / 180) * Math.exp(-(along * along) / 1500);
  return canyon * -10.5 + banks * 3.8;
}
export function height(x: number, z: number, variant: LandVariant = "ridges") {
  const base = variant === "ridges" ? layeredRidges(x, z) : variant === "rift" ? deepFaultField(x, z) : islandTerraces(x, z);
  if (variant === "rift") {
    // A sinuous fault cuts through the field. The narrow negative core and
    // two raised shoulders remain obvious even at the low camera height.
    const fault = x * .74 + Math.sin(z * .043) * 15 - 12;
    const core = Math.exp(-(fault * fault) / 34);
    const shoulders = Math.exp(-(fault * fault) / 180);
    return base - core * 10 + shoulders * 3.2 + Math.sin(z * .16) * core * 1.8;
  }
  if (variant === "terraces") {
    // Quantized shelves form a stepped plateau. Horizontal ridges break the
    // shelves into visible bands instead of merely changing their amplitude.
    const level = Math.floor((base + 14) / 3.8) * 3.8 - 14;
    const shelf = 2.7 * Math.pow(Math.max(0, Math.cos(z * .075 + x * .006)), 8);
    const crossRidge = 2.4 * Math.sin(z * .12 + Math.sin(x * .02) * .8);
    return base * .15 + level * .55 + shelf * .55 + crossRidge * .35;
  }
  return base;
}
export function heightWorld(x: number, z: number, variant: LandVariant = "ridges") {
  return height(x, z, variant) + landmarkRelief(x, z, "painbomber") + landmarkRelief(x, z, "zhiji") + landmarkRelief(x, z, "virtualpad");
}
export function heightAtLandmark(x: number, z: number, id: LandmarkTerrainId, variant: LandVariant = "ridges") {
  return height(x, z, variant) + landmarkRelief(x, z, id);
}
export function fillTerrainRows(
  data: Float32Array,
  width: number,
  rows: number,
  start: number,
  end: number,
  variant: LandVariant = "ridges",
  includeLandmarks = false,
) {
  if (data.length < width * rows * 4) throw new RangeError("Terrain buffer is smaller than width × rows × 4");
  const first = Math.max(0, Math.min(rows, Math.floor(start)));
  const last = Math.max(first, Math.min(rows, Math.floor(end)));
  for (let y=first; y<last; y++) {
    const z=45-y/(rows-1)*205;
    for (let x=0; x<width; x++) {
      const offset=(y*width+x)*4, wx=(x/(width-1)-.5)*200;
      data[offset]=wx; data[offset+1]=(includeLandmarks ? heightWorld(wx,z,variant) : height(wx,z,variant)); data[offset+2]=z; data[offset+3]=1;
    }
  }
}
export function makeTerrain(width: number, rows: number, variant: LandVariant = "ridges", includeLandmarks = true) {
  const data = new Float32Array(width*rows*4);
  fillTerrainRows(data, width, rows, 0, rows, variant, includeLandmarks);
  return data;
}
