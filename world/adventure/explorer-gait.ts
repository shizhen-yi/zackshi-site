import * as THREE from 'three';

export type Gait = 'Walk' | 'Run';

// Measured from the lower, rearward-moving toe in the shipped explorer
// clips at the in-game 1.87 m scale. Strike and support use normalized time.
const gaitProfiles = {
  Walk: {authoredSpeed: 1.75, speed: 2.25, strikes: [.286, .815], support: [.51, .485], entryLead: .076},
  Run: {authoredSpeed: 4.53, speed: 5.45, strikes: [.408, .901], support: [.248, .268], entryLead: .10},
} as const;

export function isGait(name: string): name is Gait {
  return name === 'Walk' || name === 'Run';
}

export function gaitSpeed(gait: Gait) { return gaitProfiles[gait].speed; }

export function gaitTimeScale(gait: Gait, speed: number) {
  return THREE.MathUtils.clamp(speed, 0, gaitSpeed(gait)) / gaitProfiles[gait].authoredSpeed;
}

export function gaitTurnScale(forwardAlignment: number) {
  return THREE.MathUtils.lerp(.18, 1, THREE.MathUtils.smoothstep(forwardAlignment, -.65, .50));
}

export function transferGaitPhase(gait: Gait, previous?: Gait, phase = 0) {
  const {strikes: [left, right], entryLead} = gaitProfiles[gait];
  // Enter just before contact so the first toe plant and its cue occur on
  // the same animated step.
  if (!previous) return left - entryLead;

  // The clips divide the stride differently. Match both contact landmarks
  // and keep motion between them in the same part of the step.
  const [oldLeft, oldRight] = gaitProfiles[previous].strikes;
  const oldStep = oldRight - oldLeft, step = right - left;
  const elapsed = THREE.MathUtils.euclideanModulo(phase - oldLeft, 1);
  const mapped = elapsed < oldStep
    ? elapsed * step / oldStep
    : step + (elapsed - oldStep) * (1 - step) / (1 - oldStep);
  return THREE.MathUtils.euclideanModulo(left + mapped, 1);
}

export function createExplorerAnimationBlend() {
  const active = new Set<THREE.AnimationAction>();
  let blend: {
    target: THREE.AnimationAction;
    from: Array<{action: THREE.AnimationAction; weight: number}>;
    elapsed: number;
    duration: number;
  } | undefined;

  return {
    has(action: THREE.AnimationAction) { return active.has(action); },
    play(action: THREE.AnimationAction, duration: number) {
      if (!active.size) {
        action.setEffectiveWeight(1).play();
        active.add(action);
        return;
      }
      if (!active.has(action)) {
        action.setEffectiveWeight(0).play();
        active.add(action);
      }
      // A new input can arrive during any previous blend. Start from the
      // weights that produced the last visible pose, including outgoing clips.
      const from = Array.from(active, track => ({action: track, weight: track.getEffectiveWeight()}));
      blend = {target: action, from, duration, elapsed: 0};
    },
    advance(dt: number) {
      if (!blend) return;
      blend.elapsed += dt;
      const fraction = Math.min(1, blend.elapsed / blend.duration);
      // Carry the current stride through the first moments of a stop.
      // Both hands settle before the idle clip takes full weight.
      const stopping = blend.target.getClip().name === 'Idle';
      const mix = stopping ? THREE.MathUtils.smoothstep(fraction, 0, 1) : fraction;
      for (const {action, weight} of blend.from) {
        if (stopping && isGait(action.getClip().name)) {
          action.setEffectiveTimeScale(THREE.MathUtils.damp(action.getEffectiveTimeScale(), 0, 16, dt));
        }
        action.setEffectiveWeight(THREE.MathUtils.lerp(weight, action === blend.target ? 1 : 0, mix));
      }
      if (fraction < 1) return;
      for (const {action} of blend.from) {
        if (action === blend.target) continue;
        action.stop();
        active.delete(action);
      }
      blend = undefined;
    },
  };
}

// Slow the current stride toward its next footfall during a running jump.
export function airborneStrideRate(gait:Gait, phase:number, duration:number) {
  const [left,right]=gaitProfiles[gait].strikes;
  const remaining=(phase<left?left:phase<right?right:1+left)-phase;
  return Math.min(.8,remaining*duration*5);
}

export function crossedFootstrike(gait: Gait, previous: number, phase: number) {
  for (const side of [0, 1] as const) {
    const strike = gaitProfiles[gait].strikes[side];
    if (previous <= phase ? previous < strike && strike <= phase : strike > previous || strike <= phase) return side;
  }
}

export function explorerBone(model: THREE.Object3D, name: string) {
  return model.getObjectByName(`mixamorig${name}`) ?? model.getObjectByName(`mixamorig:${name}`);
}

/** Keep the planted toe fixed as the body and animated knee travel over it. */
export function createExplorerFooting(model: THREE.Object3D) {
  const feet = ['Left', 'Right'].map(side => {
    const hip = explorerBone(model, side + 'UpLeg');
    const knee = explorerBone(model, side + 'Leg');
    const ankle = explorerBone(model, side + 'Foot');
    const toe = explorerBone(model, side + 'ToeBase');
    return hip && knee && ankle && toe ? {hip, knee, ankle, toe, planted: false, grip: 0, gripIn: .047, anchor: new THREE.Vector3()} : undefined;
  });
  const first = new THREE.Vector3(), middle = new THREE.Vector3(), end = new THREE.Vector3();
  const goal = new THREE.Vector3(), toeWorld = new THREE.Vector3(), correction = new THREE.Vector3();
  const direction = new THREE.Vector3(), bend = new THREE.Vector3(), nextKnee = new THREE.Vector3();
  const initialDirection = new THREE.Vector3(), desiredDirection = new THREE.Vector3();
  const delta = new THREE.Quaternion(), parentRotation = new THREE.Quaternion();
  const parentInverse = new THREE.Quaternion(), originalAnkle = new THREE.Quaternion();
  let lastGait: Gait | undefined;
  let stopTime = Infinity;

  function aimJoint(joint: THREE.Object3D, start: THREE.Vector3, before: THREE.Vector3, after: THREE.Vector3) {
    initialDirection.subVectors(before, start).normalize();
    desiredDirection.subVectors(after, start).normalize();
    delta.setFromUnitVectors(initialDirection, desiredDirection);
    joint.parent!.getWorldQuaternion(parentRotation);
    delta.premultiply(parentInverse.copy(parentRotation).invert()).multiply(parentRotation);
    joint.quaternion.premultiply(delta);
    joint.updateMatrixWorld(true);
  }

  function solve(foot: NonNullable<typeof feet[number]>) {
    foot.hip.getWorldPosition(first);
    foot.knee.getWorldPosition(middle);
    foot.ankle.getWorldPosition(end);
    foot.ankle.getWorldQuaternion(originalAnkle);
    goal.addVectors(end, correction);
    direction.subVectors(goal, first);
    const distance = direction.length();
    const upper = first.distanceTo(middle), lower = middle.distanceTo(end);
    if (distance < .001 || upper < .001 || lower < .001) return;
    direction.divideScalar(distance);
    const reach = THREE.MathUtils.clamp(distance, Math.abs(upper - lower) + .001, upper + lower - .001);
    const along = (upper * upper + reach * reach - lower * lower) / (2 * reach);
    bend.subVectors(middle, first).addScaledVector(direction, -bend.dot(direction));
    if (bend.lengthSq() < .000001) return;
    bend.normalize();
    nextKnee.copy(first).addScaledVector(direction, along)
      .addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
    goal.copy(first).addScaledVector(direction, reach);
    aimJoint(foot.hip, first, middle, nextKnee);
    foot.knee.getWorldPosition(middle);
    foot.ankle.getWorldPosition(end);
    aimJoint(foot.knee, middle, end, goal);
    foot.knee.getWorldQuaternion(parentRotation);
    foot.ankle.quaternion.copy(parentRotation.invert().multiply(originalAnkle));
    foot.ankle.updateMatrixWorld(true);
  }

  const restHeight=model.position.y;
  return {
    // Lift the ankles relative to the pelvis before lowering the whole rig.
    // Both feet keep the world positions chosen by the current stride.
    compress(distance: number) {
      model.position.y=restHeight-distance;
      if(distance<=0)return;
      correction.set(0,distance,0);
      for(const foot of feet)if(foot)solve(foot);
    },
    toe(side: 0 | 1, target: THREE.Vector3) { return feet[side]?.toe.getWorldPosition(target); },
    update(gait: Gait | undefined, phase: number, ground: (x: number, z: number) => number, groundedStopDt?: number, firstArrivalStrike?: 0 | 1) {
      const profile = gait ? gaitProfiles[gait] : undefined;
      const stopping = !profile && groundedStopDt !== undefined;
      stopTime = gait ? 0 : stopping ? stopTime + groundedStopDt : Infinity;
      // Carry the last firm plant into the idle blend, then release it.
      const settle = stopping ? THREE.MathUtils.smoothstep(stopTime, .11, .36) : 1;
      const stopGrip = 1 - settle;
      const stopLift = stopping ? .026 * Math.sin(Math.PI * settle) : 0;
      for (const [index, foot] of feet.entries()) {
        if (!foot) continue;
        if (profile && !lastGait) foot.planted = false;
        const stance = profile ? THREE.MathUtils.euclideanModulo(phase - profile.strikes[index], 1) : 1;
        const duration = profile?.support[index] ?? 0;
        if (profile ? stance >= duration : stopGrip <= 0) { foot.planted = false; continue; }
        foot.toe.getWorldPosition(toeWorld);
        if (profile && !foot.planted) {
          foot.anchor.copy(toeWorld);
          const floor = ground(toeWorld.x, toeWorld.z);
          // Keep the first landing contact close to the actual surface. The
          // authored stride keeps its wider tolerance for ordinary terrain.
          const landingCeiling = index === firstArrivalStrike ? .045 : .075;
          foot.anchor.y = THREE.MathUtils.clamp(toeWorld.y, floor + .012, floor + landingCeiling);
          foot.gripIn = index === firstArrivalStrike ? .025 : .047;
          foot.planted = true;
        }
        if (profile) {
          foot.grip = THREE.MathUtils.smoothstep(stance, 0, foot.gripIn)
            * (1 - THREE.MathUtils.smoothstep(stance, duration - .064, duration));
        }
        correction.set(0, 0, 0);
        if (foot.planted) {
          // Release a point taken beyond reach by a turn or collision.
          correction.subVectors(foot.anchor, toeWorld);
          const reach = correction.length();
          if (reach >= .31) foot.planted = false;
          const grip = foot.grip * (1 - THREE.MathUtils.smoothstep(reach, .16, .31));
          correction.multiplyScalar(grip * (profile ? 1 : stopGrip));
          correction.y += stopLift * grip;
        }
        if (stopping) {
          // Blending bent knees into a wide idle stance can sweep the free
          // boot below the floor even after the last anchor is out of reach.
          const floor = ground(toeWorld.x + correction.x, toeWorld.z + correction.z);
          const lift = THREE.MathUtils.clamp(floor + .012 - toeWorld.y - correction.y, 0, .12);
          correction.y += lift * (1 - THREE.MathUtils.smoothstep(stopTime, .24, .36));
        }
        if (correction.lengthSq() < .000004) continue;
        solve(foot);
      }
      lastGait = gait;
    },
  };
}
