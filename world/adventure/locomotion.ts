export type LocomotionPosition = {x: number; y: number; z: number};
export type GroundHeight = (x: number, z: number) => number;
export type LocomotionObstacle = {x: number; z: number; r: number; height: number};

export type LocomotionInput = {
  position: LocomotionPosition;
  velocityY: number;
  dt: number;
  /** Horizontal velocity in world units/second, not a displacement. */
  desiredDxDz: {x: number; z: number};
  jumpRequested?: boolean;
  groundHeight: GroundHeight;
  obstacles?: readonly LocomotionObstacle[];
  worldRadius: number;
};

export type LocomotionOutput = {
  position: LocomotionPosition;
  verticalVelocity: number;
  grounded: boolean;
  moving: boolean;
};

const PLAYER_RADIUS = 0.34;
const STEP_HEIGHT = 0.25;
const GRAVITY = 14.8;
const JUMP_SPEED = 5.2;
const MAX_SLOPE = 1; // tan(45 degrees)
const SLOPE_SAMPLE = 0.25;
const SLIDE_SPEED = 3.2; // Horizontal metres per second on a steep face.

function length(x: number, z: number) { return Math.hypot(x, z); }

function insideHorizontalRadius(x: number, z: number, radius: number) {
  return Math.abs(x) < radius && Math.abs(z) < radius && length(x, z) < radius;
}

function terrainGradient(groundHeight: GroundHeight, x: number, z: number, currentHeight: number) {
  const e = SLOPE_SAMPLE;
  return {
    x: (groundHeight(x + e, z) - currentHeight) / e,
    z: (groundHeight(x, z + e) - currentHeight) / e,
  };
}

/**
 * Advances a small, deterministic third-person capsule approximation.
 * `position.y` is the player's foot height. Obstacles use world-space top
 * heights, while `desiredDxDz` is a horizontal velocity.
 */
export function stepLocomotion(input: LocomotionInput): LocomotionOutput {
  const obstacles = input.obstacles ?? [];
  const position = {x: input.position.x, y: input.position.y, z: input.position.z};
  let velocityY = Number.isFinite(input.velocityY) ? input.velocityY : 0;
  const dt = Math.max(0, Math.min(input.dt, 2));
  let currentGround = input.groundHeight(position.x, position.z);
  let supportAtStart = currentGround;
  for (const obstacle of obstacles) {
    if (position.y >= obstacle.height - 0.05
      && insideHorizontalRadius(position.x - obstacle.x, position.z - obstacle.z, obstacle.r + PLAYER_RADIUS)) {
      supportAtStart = Math.max(supportAtStart, obstacle.height);
    }
  }
  let grounded = position.y <= supportAtStart + 0.015 && velocityY <= 0;
  if (grounded) { position.y = supportAtStart; velocityY = 0; }

  // Substepping makes a fast movement and a large tab-resume dt unable to tunnel
  // through a circular wall. 1/120 s is still cheap for this small pure function.
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  const dx = input.desiredDxDz.x * h, dz = input.desiredDxDz.z * h;
  const limit = Math.max(0, input.worldRadius - PLAYER_RADIUS);
  let moved = false;
  let gradient: {x: number; z: number} | undefined;
  for (let step = 0; step < steps; step += 1) {
    const oldX = position.x, oldZ = position.z, oldY = position.y;
    let moveDx = dx, moveDz = dz;
    let sliding = false;
    if (grounded && oldY <= currentGround + 0.001) {
      gradient ??= terrainGradient(input.groundHeight, oldX, oldZ, currentGround);
      const grade = length(gradient.x, gradient.z);
      if (grade > MAX_SLOPE) {
        sliding = true;
        const uphillX = gradient.x / grade, uphillZ = gradient.z / grade;
        const uphillInput = Math.max(0, moveDx * uphillX + moveDz * uphillZ);
        const downhill = uphillInput + SLIDE_SPEED * h;
        moveDx -= uphillX * downhill;
        moveDz -= uphillZ * downhill;
      }
    }
    // A sliding contact offers no footing for another jump up the cliff.
    if (step === 0 && input.jumpRequested && grounded && !sliding) {
      velocityY = JUMP_SPEED;
      grounded = false;
    }
    const distance = length(moveDx, moveDz);
    let nextX = position.x + moveDx, nextZ = position.z + moveDz;
    const radial = length(nextX, nextZ);
    if (radial > limit && radial > 0) { nextX *= limit / radial; nextZ *= limit / radial; }

    // Keep sharp upward terrain discontinuities solid. Downhill travel remains
    // valid, including the gravity slide above.
    let nextGround = nextX === oldX && nextZ === oldZ ? currentGround : input.groundHeight(nextX, nextZ);
    if (nextGround - currentGround > distance * MAX_SLOPE + STEP_HEIGHT) {
      nextX = oldX; nextZ = oldZ; nextGround = currentGround;
    }

    // Resolve horizontal solid collisions. A low obstacle can be climbed; a
    // higher one blocks and leaves the remaining movement tangent to its edge.
    const sampledX = nextX, sampledZ = nextZ;
    for (let pass = 0; pass < 3; pass += 1) {
      let adjusted = false;
      for (const obstacle of obstacles) {
        const ox = nextX - obstacle.x, oz = nextZ - obstacle.z;
        const min = obstacle.r + PLAYER_RADIUS;
        if (Math.abs(ox) >= min || Math.abs(oz) >= min) continue;
        const canStep = obstacle.height - currentGround <= STEP_HEIGHT;
        const alreadyAbove = position.y >= obstacle.height - 0.01;
        if (canStep || alreadyAbove) continue;
        const d = length(ox, oz);
        if (d >= min) continue;
        const nx = d > 1e-6 ? ox / d : (moveDx || moveDz ? moveDx / Math.max(distance, 1e-6) : 1);
        const nz = d > 1e-6 ? oz / d : (moveDx || moveDz ? moveDz / Math.max(distance, 1e-6) : 0);
        nextX = obstacle.x + nx * min;
        nextZ = obstacle.z + nz * min;
        adjusted = true;
      }
      if (!adjusted) break;
    }
    position.x = nextX; position.z = nextZ;
    const horizontalMoved = length(position.x - oldX, position.z - oldZ) > 1e-7;
    moved ||= horizontalMoved;

    velocityY -= GRAVITY * h;
    const candidateY = position.y + velocityY * h;
    if (position.x !== oldX || position.z !== oldZ) gradient = undefined;
    currentGround = nextX === sampledX && nextZ === sampledZ ? nextGround : input.groundHeight(nextX, nextZ);
    let support = currentGround;
    for (const obstacle of obstacles) {
      const lowStep = obstacle.height - currentGround <= STEP_HEIGHT;
      const landing = oldY >= obstacle.height - 0.02 && candidateY <= obstacle.height;
      if (obstacle.height > support && (lowStep || landing)
        && insideHorizontalRadius(position.x - obstacle.x, position.z - obstacle.z, obstacle.r + PLAYER_RADIUS)) {
        support = obstacle.height;
      }
    }
    // A supported walker follows small downhill steps. Treating every tiny
    // drop as free fall switches the rig to its airborne pose on ordinary slopes.
    const followsGround = grounded && horizontalMoved && oldY >= support && oldY - support <= STEP_HEIGHT;
    if (followsGround || (candidateY <= support && (oldY >= support - 0.02 || velocityY <= 0))) {
      position.y = support; velocityY = 0; grounded = true;
    } else {
      position.y = candidateY; grounded = false;
    }
    if (position.y < currentGround) { position.y = currentGround; velocityY = 0; grounded = true; }
  }
  return {position, verticalVelocity: velocityY, grounded, moving: moved};
}

export const LOCOMOTION_CONSTANTS = {playerRadius: PLAYER_RADIUS, stepHeight: STEP_HEIGHT, gravity: GRAVITY, jumpSpeed: JUMP_SPEED};
