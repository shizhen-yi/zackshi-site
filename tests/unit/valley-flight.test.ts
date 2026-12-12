import {describe, expect, it} from 'vitest';
import {Vector3} from 'three';
import {FLIGHT, ValleyFlight} from '../../world/adventure/flight';

const empty = new Set<string>();
const hold = (...keys: string[]) => new Set(keys);

function advance(flight: ValleyFlight, seconds: number, keys: ReadonlySet<string> = empty, dt = 1 / 30) {
  let elapsed = 0;
  while (elapsed < seconds) {
    const step = Math.min(dt, seconds - elapsed);
    flight.step(step, keys, false);
    elapsed += step;
  }
}

describe('ValleyFlight', () => {
  it('trades speed for altitude and lets a sprint outpace a dive', () => {
    function speedAfter(...keys: string[]) {
      const flight = new ValleyFlight(new Vector3(0, 1, 0), 0);
      advance(flight, FLIGHT.lift);
      advance(flight, 1, hold(...keys));
      return flight.speed;
    }
    const cruise = speedAfter();
    const dive = speedAfter('KeyS');
    expect(speedAfter('KeyW')).toBeLessThan(cruise);
    expect(dive).toBeGreaterThan(cruise);
    expect(speedAfter('ShiftLeft')).toBeGreaterThan(dive);
  });

  it('keeps a long-press sprint inside the thermal radius', () => {
    // Start just inside the rim and point outward so the clamp is exercised
    // without relying on an arbitrary amount of simulation time.
    const flight = new ValleyFlight(new Vector3(FLIGHT.radius - .1, FLIGHT.floor, 0), -Math.PI / 2);
    advance(flight, FLIGHT.lift + .2);
    let maximumRadius = 0;
    for (let frame = 0; frame < 180; frame += 1) {
      flight.step(1 / 30, hold('ShiftLeft', 'KeyW'), false);
      maximumRadius = Math.max(maximumRadius, Math.hypot(flight.position.x, flight.position.z));
    }
    expect(maximumRadius).toBeLessThanOrEqual(FLIGHT.radius + 1e-7);
    expect(maximumRadius).toBeGreaterThan(FLIGHT.radius - .01);
  });

  it('preserves different departure points and turns toward the rim when flying outward', () => {
    const first = new ValleyFlight(new Vector3(FLIGHT.radius - 2, FLIGHT.floor, 0), -Math.PI / 2);
    const second = new ValleyFlight(new Vector3(0, FLIGHT.floor + 1, -(FLIGHT.radius - 2)), 0);
    advance(first, FLIGHT.lift + .2);
    advance(second, FLIGHT.lift + .2);
    const firstOrigin = first.origin.clone();
    const secondOrigin = second.origin.clone();
    let observedTurning = false;
    for (let frame = 0; frame < 105; frame += 1) {
      first.step(1 / 30, hold('KeyW'), false);
      second.step(1 / 30, hold('KeyW'), false);
      observedTurning ||= first.turning || second.turning;
    }
    expect(first.origin).toEqual(firstOrigin);
    expect(second.origin).toEqual(secondOrigin);
    expect(first.position.distanceTo(second.position)).toBeGreaterThan(1);
    expect(observedTurning).toBe(true);
  });

  it('clamps sustained climb and dive to the exported altitude limits', () => {
    const flight = new ValleyFlight(new Vector3(0, FLIGHT.floor, 0), 0);
    advance(flight, FLIGHT.lift + .2);
    let highest = -Infinity;
    let lowest = Infinity;
    for (let frame = 0; frame < 900; frame += 1) {
      flight.step(1 / 30, hold(frame < 450 ? 'ArrowUp' : 'ArrowDown'), false);
      highest = Math.max(highest, flight.position.y);
      lowest = Math.min(lowest, flight.position.y);
    }
    expect(highest).toBeLessThanOrEqual(FLIGHT.ceiling);
    expect(lowest).toBeGreaterThanOrEqual(FLIGHT.floor);
  });

  it('honours an active recall during takeoff and lands at the exact origin', () => {
    const origin = new Vector3(4, FLIGHT.floor + 2, -6);
    const flight = new ValleyFlight(origin, .4);
    flight.returnHome();
    advance(flight, FLIGHT.lift - .05, hold('KeyW'));
    expect(flight.readout().phase).toBe('returning');
    let landed = false;
    for (let frame = 0; frame < 600; frame += 1) {
      landed = flight.step(1 / 60, hold('KeyW'), false);
      if (landed) break;
    }
    expect(landed).toBe(true);
    expect(flight.position).toEqual(origin);
  });

  it('returns on the duration boundary and touches down at the exact departure point', () => {
    const origin = new Vector3(-8, FLIGHT.floor + 3, 9);
    const flight = new ValleyFlight(origin, -Math.PI / 3);
    advance(flight, FLIGHT.duration - .1, hold('ShiftRight', 'KeyW'));
    expect(flight.readout().phase).toBe('flying');
    flight.step(.1, hold('ShiftRight', 'KeyW'), false);
    expect(flight.readout().phase).toBe('returning');
    let landed = false;
    for (let frame = 0; frame < 600; frame += 1) {
      landed = flight.step(1 / 60, empty, false);
      if (landed) break;
    }
    expect(landed).toBe(true);
    expect(flight.position).toEqual(origin);
    expect(flight.readout().altitude).toBe(Math.round(origin.y));
  });
});
