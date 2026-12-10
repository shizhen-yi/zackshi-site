import {CANOPY_SPRINGS, MOUNTAIN_STREAMS, RAINFOREST_GROVES, RIVER_FORKS, SPAWN} from './terrain';

type Mix = {level: number; cutoff: number; pan: number};
type RiverPoint = ReturnType<(typeof RIVER_FORKS)[number]>;

// The same curves feed the water meshes. The nearest point along each bend
// becomes the source so the river stays beside the listener along the bank.
const riverPaths = RIVER_FORKS.map(course => Array.from({length: 25}, (_, i) => course(i / 24)));

function riverMix(path: readonly RiverPoint[], x: number, z: number, rightX: number, rightZ: number): Mix {
  let distanceSquared = Infinity, offsetX = 0, offsetZ = 0, width = 0;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    const dx = to.x - from.x, dz = to.z - from.z;
    const t = Math.min(1, Math.max(0, ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz)));
    const sourceX = from.x + t * dx - x, sourceZ = from.z + t * dz - z;
    const square = sourceX * sourceX + sourceZ * sourceZ;
    if (square >= distanceSquared) continue;
    distanceSquared = square;
    offsetX = sourceX;
    offsetZ = sourceZ;
    width = from.width + t * (to.width - from.width);
  }
  const distance = Math.sqrt(distanceSquared);
  const bankDistance = Math.max(0, distance - width);
  const near = Math.max(0, 1 - bankDistance / 14);
  const proximity = near * near * (3 - 2 * near);
  const pan = .78 * Math.min(1, Math.max(-1, (offsetX * rightX + offsetZ * rightZ) / Math.max(4, distance)));
  return {level: .18 * proximity, cutoff: 850 + 3550 * proximity, pan};
}

function arrivalFade(progress: number, start: number) {
  const blend = Math.min(1, Math.max(0, (progress - start) / (1 - start)));
  return blend * blend * (3 - 2 * blend);
}

export const rainforestArrival = (progress: number) => arrivalFade(progress, .64);
export const rainforestWaterArrival = (progress: number) => arrivalFade(progress, .75);

export function rainforestMixAt(x: number, z: number, rightX: number, rightZ: number) {
  let openness = 1;
  for (const [groveX, groveZ, radius] of RAINFOREST_GROVES) {
    const distance = Math.hypot(x - groveX, z - groveZ) - radius;
    openness = Math.min(openness, Math.max(0, distance / 17));
  }
  const forest = {level: .37 - .16 * openness, cutoff: 8400 - 3100 * openness, pan: 0};
  const bearing = (dx: number, dz: number, distance: number) =>
    Math.min(1, Math.max(-1, (dx * rightX + dz * rightZ) / distance));
  const falls = MOUNTAIN_STREAMS.map(([river, , , endX, endZ]) => {
    const dx = endX + Math.sin(7.6 + river) * 2.5 - x;
    const dz = endZ - z;
    const distance = Math.max(1, Math.hypot(dx, dz));
    const proximity = 1 / (1 + (distance / 47) ** 2);
    return {level: (river<2?.31:.18) * proximity, cutoff: 520 + 1950 * proximity,
      pan: .82 * bearing(dx, dz, distance)};
  });
  const pools = CANOPY_SPRINGS.map(spring => {
    const dx = spring.x - x, dz = spring.z - z;
    const distance = Math.hypot(dx, dz);
    // Use the pool's elliptical edge along the listener's approach.
    const radius = distance / Math.max(.01, Math.hypot(dx / spring.rx, dz / spring.rz));
    const bankDistance = Math.max(0, distance - radius);
    const near = Math.max(0, 1 - bankDistance / 12);
    const proximity = near * near * (3 - 2 * near);
    const spread = Math.min(1, distance / 3);
    return {level: .27 * proximity, cutoff: 700 + 4450 * proximity,
      pan: .87 * spread * bearing(dx, dz, Math.max(.01, distance))};
  });
  const rivers = riverPaths.map(path => riverMix(path, x, z, rightX, rightZ));
  return {forest, falls, pools, rivers};
}

function startLoop(context: BaseAudioContext, output: AudioNode, buffer: AudioBuffer, offset: number) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = .5;
  const volume = context.createGain();
  const bearing = context.createStereoPanner();
  volume.gain.value = 0;
  source.connect(filter).connect(volume).connect(bearing).connect(output);
  source.start(0, offset);
  return {
    follow(mix: Mix, presence: number, now: number) {
      volume.gain.setTargetAtTime(mix.level * presence, now, .33);
      filter.frequency.setTargetAtTime(mix.cutoff, now, .24);
      bearing.pan.setTargetAtTime(mix.pan, now, .19);
    },
    dispose() {
      source.stop();
      for (const node of [source, filter, volume, bearing]) node.disconnect();
    },
  };
}

export function createRainforestAudio(context: BaseAudioContext, output: AudioNode) {
  const bus = context.createGain();
  bus.connect(output);
  let forest: ReturnType<typeof startLoop> | undefined;
  let falls: ReturnType<typeof startLoop>[] = [];
  let pools: ReturnType<typeof startLoop>[] = [];
  let rivers: ReturnType<typeof startLoop>[] = [];
  let x = SPAWN.x, z = SPAWN.z, rightX = 1, rightZ = 0, presence = 0, waterPresence = 0;
  let updateAt = 0;

  function refresh(now=context.currentTime) {
    updateAt = now + .13;
    const mix = rainforestMixAt(x, z, rightX, rightZ);
    forest?.follow(mix.forest, presence, now);
    falls.forEach((source, index) => source.follow(mix.falls[index], presence, now));
    pools.forEach((source, index) => source.follow(mix.pools[index], waterPresence, now));
    rivers.forEach((source, index) => source.follow(mix.rivers[index], waterPresence, now));
  }

  return {
    addForest(buffer: AudioBuffer) {
      forest = startLoop(context, bus, buffer, 0);
      refresh();
    },
    addFalls(buffer: AudioBuffer) {
      // Keep every stagger inside the clip as the number of falls grows.
      falls = MOUNTAIN_STREAMS.map((_, index) => startLoop(context, bus, buffer, (index * .47 % 1) * buffer.duration));
      refresh();
    },
    addWater(buffer: AudioBuffer) {
      pools = CANOPY_SPRINGS.map((_, index) => startLoop(context, bus, buffer, index * buffer.duration / CANOPY_SPRINGS.length));
      rivers = RIVER_FORKS.map((_, index) => startLoop(context, bus, buffer, (.13 + index * .38) * buffer.duration));
      refresh();
    },
    hasForest: () => Boolean(forest),
    follow(nextX:number,nextZ:number,nextRightX:number,nextRightZ:number,strength:number,waterStrength:number,now=context.currentTime) {
      const enteringOrLeaving = (strength === 0) !== (presence === 0);
      x = nextX;
      z = nextZ;
      rightX = nextRightX;
      rightZ = nextRightZ;
      presence = strength;
      waterPresence = waterStrength;
      if (enteringOrLeaving || now >= updateAt) refresh(now);
    },
    makeRoom() {
      const now = context.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(.52, now, .09);
      bus.gain.setTargetAtTime(1, now + .65, .26);
    },
    dispose() {
      forest?.dispose();
      falls.forEach(source => source.dispose());
      pools.forEach(source => source.dispose());
      rivers.forEach(source => source.dispose());
      bus.disconnect();
    },
  };
}
