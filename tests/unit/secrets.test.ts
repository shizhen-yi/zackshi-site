import { describe, expect, test } from "vitest";
import { createSecrets } from "../../world/scenes/secrets";

describe("createSecrets", () => {
  test("recognizes three evenly spaced taps", () => {
    const secrets = createSecrets();
    expect(secrets.tap(10, 10, 0)).toBe(false);
    expect(secrets.tap(11, 10, .3)).toBe(false);
    expect(secrets.tap(10, 11, .6)).toBe(true);
    expect(secrets.tap(10, 11, .9)).toBe(false);
  });

  test("accepts the documented timing boundaries and rejects a too-fast beat", () => {
    const atLower = createSecrets();
    expect(atLower.tap(0, 0, 0)).toBe(false);
    expect(atLower.tap(1, 0, .22)).toBe(false);
    expect(atLower.tap(0, 1, .44)).toBe(true);

    const atUpper = createSecrets();
    atUpper.tap(0, 0, 0);
    atUpper.tap(1, 0, 1.2);
    expect(atUpper.tap(0, 1, 2.4)).toBe(true);

    const tooFast = createSecrets();
    tooFast.tap(0, 0, 0);
    tooFast.tap(1, 0, .21);
    expect(tooFast.tap(0, 1, .42)).toBe(false);
  });

  test("does not treat distant stray taps as part of the rhythm", () => {
    const secrets = createSecrets();
    secrets.tap(0, 0, 0);
    secrets.tap(100, 100, .3);
    expect(secrets.tap(0, 0, .6)).toBe(false);
    expect(secrets.tap(0, 0, .9)).toBe(false);
  });

  test("recognizes one full dial turn across exact quarter-turn boundaries", () => {
    const secrets = createSecrets();
    expect(secrets.turn(0)).toBe(false);
    expect(secrets.turn(Math.PI / 2)).toBe(false);
    expect(secrets.turn(Math.PI)).toBe(false);
    expect(secrets.turn(Math.PI * 1.5)).toBe(false);
    expect(secrets.turn(Math.PI * 2)).toBe(true);
    expect(secrets.turn(Math.PI * 2.5)).toBe(false);
  });

  test("resetDial clears rotation without clearing the discovered turn", () => {
    const secrets = createSecrets();
    secrets.turn(0);
    secrets.turn(Math.PI);
    secrets.resetDial();
    expect(secrets.turn(Math.PI / 2)).toBe(false);
    expect(secrets.turn(Math.PI)).toBe(false);
  });
});
