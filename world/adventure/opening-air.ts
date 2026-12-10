function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

function smooth(low: number, high: number, value: number) {
  const x = clamp((value - low) / (high - low), 0, 1);
  return x * x * (3 - 2 * x);
}

/** Sound follows the visual flight, including a pause for a slow first load. */
export function openingAirAt(progress: number) {
  const approach = smooth(.07, .29, progress);
  const flyby = approach * (1 - smooth(.36, .58, progress));
  const valley = smooth(.55, .96, progress);
  const crossing = smooth(.22, .49, progress);

  return {
    bodyCutoff: 360 + 680 * flyby + 245 * valley,
    bodyGain: .63 + .7 * flyby + .12 * valley,
    bodyPan: (.54 * crossing - .28) * flyby - .10 * valley,
    detailFrequency: 970 + 440 * flyby + 260 * valley,
    detailGain: .025 + .33 * flyby + .25 * valley,
    detailPan: (.95 * crossing - .48) * approach + .19 * valley * (1 - flyby),
  };
}

export function valleyAirAt(x: number, z: number, rightX: number, rightZ: number, seconds: number) {
  // The southern trailhead is sheltered by the rocks. Air opens up across
  // the valley floor and stays anchored to the west as the camera turns.
  const shelter = Math.hypot((x + 4) / 16, (z - 15) / 19);
  const exposure = .54 + .46 * smooth(.38, 1.58, shelter);
  const breeze = .50 + .22 * Math.sin(seconds * .66) + .13 * Math.sin(seconds * .23 + 1.1);
  const bearing = clamp(-.89 * rightX + .45 * rightZ, -.98, .98);
  return {
    bodyCutoff: 500 + 260 * breeze * exposure,
    bodyGain: .59 + .43 * breeze * exposure,
    bodyPan: bearing * .37,
    detailFrequency: 1240 + 590 * exposure + 235 * breeze,
    detailGain: .24 + .58 * breeze * exposure,
    detailPan: bearing * .55 + .15 * Math.sin(seconds * .37),
  };
}

type AirMix = ReturnType<typeof openingAirAt>;
type AirListener = {x: number; z: number; rightX: number; rightZ: number};

function blendAir(from: AirMix, to: AirMix, weight: number): AirMix {
  const mix = (a: number, b: number) => a + (b - a) * weight;
  return {
    bodyCutoff: mix(from.bodyCutoff, to.bodyCutoff),
    bodyGain: mix(from.bodyGain, to.bodyGain),
    bodyPan: mix(from.bodyPan, to.bodyPan),
    detailFrequency: mix(from.detailFrequency, to.detailFrequency),
    detailGain: mix(from.detailGain, to.detailGain),
    detailPan: mix(from.detailPan, to.detailPan),
  };
}

/** Use one shared wind source throughout the title, descent and walkable valley. */
export function createOpeningAir(
  context: BaseAudioContext,
  source: AudioBufferSourceNode,
  output: AudioNode,
  initialProgress: number,
) {
  const body = context.createBiquadFilter();
  body.type = 'lowpass';
  body.Q.value = .55;
  const bodyVolume = context.createGain();
  const bodyPosition = context.createStereoPanner();

  // A delayed slice of the same texture gives the air some width without a
  // second source or another sound asset to load during the opening.
  const detailDelay = context.createDelay(.2);
  detailDelay.delayTime.value = .137;
  const detail = context.createBiquadFilter();
  detail.type = 'bandpass';
  detail.Q.value = .75;
  const detailVolume = context.createGain();
  const detailPosition = context.createStereoPanner();
  const windVolume = context.createGain();

  source.connect(body).connect(bodyVolume).connect(bodyPosition).connect(windVolume);
  source.connect(detailDelay).connect(detail).connect(detailVolume).connect(detailPosition).connect(windVolume);
  windVolume.connect(output);

  const controls = [body.frequency, bodyVolume.gain, bodyPosition.pan, detail.frequency, detailVolume.gain, detailPosition.pan];
  const values = (air:AirMix) =>
    [air.bodyCutoff, air.bodyGain, air.bodyPan, air.detailFrequency, air.detailGain, air.detailPan];
  values(openingAirAt(initialProgress)).forEach((value, i) => { controls[i].value = value; });
  let previous = initialProgress;
  let previousCanopy = 0;
  let nextUpdate = 0;
  let exploring = false;
  let covered = false;
  const setControls = (air:AirMix, now:number) =>
    values(air).forEach((value, i) => controls[i].setTargetAtTime(value, now, .14));

  return {
    follow(progress:number,canopy=0,now=context.currentTime,listener?: AirListener) {
      if (exploring) {
        exploring = false;
        nextUpdate = 0;
        previous = -1;
        windVolume.gain.cancelScheduledValues(now);
        windVolume.gain.setTargetAtTime(1, now, .14);
      }
      if ((progress === previous && canopy === previousCanopy) || (now < nextUpdate && progress !== 0 && progress !== 1)) return;
      previous = progress;
      previousCanopy = canopy;
      nextUpdate = now + .08;
      const flight = openingAirAt(progress);
      const valleyWeight = smooth(.74, 1, progress);
      // Move this same recording into the valley's spatial mix before the
      // player takes control. Both routes meet at the same pan and filtering.
      const air = listener && valleyWeight > 0
        ? blendAir(flight, valleyAirAt(listener.x,listener.z,listener.rightX,listener.rightZ,now), valleyWeight)
        : flight;
      air.bodyGain *= 1 - .43 * canopy;
      air.detailGain *= 1 - .38 * canopy;
      setControls(air,now);
    },
    followValley(x:number,z:number,rightX:number,rightZ:number,underCanopy=false,now=context.currentTime) {
      if (exploring && covered === underCanopy && now < nextUpdate) return;
      exploring = true;
      covered = underCanopy;
      nextUpdate = now + .14;
      const valley = valleyAirAt(x,z,rightX,rightZ,now);
      if (covered) {
        valley.bodyGain *= .57;
        valley.detailGain *= .62;
      }
      setControls(valley,now);
    },
    makeRoom() {
      if (!exploring) return;
      const now = context.currentTime;
      windVolume.gain.cancelScheduledValues(now);
      windVolume.gain.setTargetAtTime(.67, now, .077);
      windVolume.gain.setTargetAtTime(1, now + .57, .25);
    },
    dispose() {
      source.disconnect();
      for (const node of [body, bodyVolume, bodyPosition, detailDelay, detail, detailVolume, detailPosition,windVolume]) node.disconnect();
    },
  };
}

