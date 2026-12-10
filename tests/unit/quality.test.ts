import { expect, test } from "vitest";
import { PARTICLE_SPREAD_STEP, TRAIL_SAMPLE_STEP, QualityGovernor, settingsFor, spreadParticleId, type Tier } from "../../world/core/quality";

test("drops a tier after sustained slow frames", () => {
  const g = new QualityGovernor(3); let t: Tier = 3;
  for (let i = 0; i < 120; i++) t = g.sample(30);
  expect(t).toBe(2);
});
test("does not flap on a single spike", () => {
  const g = new QualityGovernor(3); for (let i = 0; i < 300; i++) g.sample(i === 50 ? 200 : 14);
  expect(g.sample(14)).toBe(3);
});
test("mobile never exceeds 2x dpr", () => { expect(settingsFor(3, true).dprCap).toBeLessThanOrEqual(2); });
test("native tiers expose one coherent raster configuration", () => {
  expect(settingsFor(2, false).msaaSamples).toBe(2);
  expect(settingsFor(3, false).dprCap).toBe(1.5);
  expect(settingsFor(0, false).bloomLevels).toBe(0);
  expect(settingsFor(3, false).bloomLevels).toBe(5);
  expect(settingsFor(0, false).resolutionScale).toBe(.65);
});

test("upgrades require much longer evidence and respect the ceiling", () => {
  const g = new QualityGovernor(2);
  for (let i = 0; i < 899; i++) expect(g.sample(16)).toBe(2);
  expect(g.sample(16)).toBe(3);
  for (let i = 0; i < 2_000; i++) expect(g.sample(16)).toBe(3);
});

test("backs off a failed upgrade without permanently pinning the lower tier", () => {
  const g = new QualityGovernor(2);
  for (let i = 0; i < 900; i++) g.sample(16);
  expect(g.currentTier).toBe(3);
  for (let i = 0; i < 200 && g.currentTier === 3; i++) g.sample(30);
  expect(g.currentTier).toBe(2);
  for (let i = 0; i < 1_000; i++) g.sample(16);
  expect(g.currentTier).toBe(2);
  for (let i = 0; i < 1_200; i++) g.sample(16);
  expect(g.currentTier).toBe(3);
});

test("a second failed retry increases but bounds the recovery window", () => {
  const g = new QualityGovernor(2);
  for (let i = 0; i < 900; i++) g.sample(16);
  for (let i = 0; i < 200 && g.currentTier === 3; i++) g.sample(30);
  for (let i = 0; i < 3_000; i++) g.sample(16);
  expect(g.currentTier).toBe(3);
  for (let i = 0; i < 200 && g.currentTier === 3; i++) g.sample(30);
  expect(g.currentTier).toBe(2);
  for (let i = 0; i < 1_000; i++) g.sample(16);
  expect(g.currentTier).toBe(2);
  for (let i = 0; i < 4_000; i++) g.sample(16);
  expect(g.currentTier).toBe(3);
});

test("invalid timing samples are ignored and the lowest tier remains valid", () => {
  const g = new QualityGovernor(0);
  for (const ms of [NaN, Infinity, -1, 0]) expect(g.sample(ms)).toBe(0);
  for (let i = 0; i < 2_000; i++) expect(g.sample(40)).toBe(0);
});

test("settings are independent values and every mobile tier stays below desktop budgets", () => {
  for (const tier of [0, 1, 2, 3] as const) {
    const mobile = settingsFor(tier, true);
    const desktop = settingsFor(tier, false);
    expect(mobile.particles).toBeLessThanOrEqual(desktop.particles);
    expect(mobile.dprCap).toBeLessThanOrEqual(desktop.dprCap);
    mobile.particles = 0;
    expect(settingsFor(tier, true).particles).toBeGreaterThan(0);
  }
});

test("alternating missed frames still reduce quality", () => {
  const g = new QualityGovernor(3);
  let tier: Tier = 3;
  for (let i = 0; i < 400; i++) tier = g.sample(i % 2 === 0 ? 33.3 : 16.7);
  expect(tier).toBeLessThan(3);
});

test("repeated missed vsyncs at about 57fps are not hidden by fast-frame decay", () => {
  const g = new QualityGovernor(2);
  let tier: Tier = 2;
  // Representative of the recorded M1 Tier 2 trace: one missed vsync per
  // twenty frames, rather than a permanently overloaded 30fps scene.
  for(let i=0;i<600;i++)tier=g.sample(i%20===19?33.3:16.7);
  expect(tier).toBe(1);
});

test("very slow hardware can step down without waiting minutes for frame-count cooldowns", () => {
  const g = new QualityGovernor(3);
  let tier: Tier = 3;
  for (let i = 0; i < 150; i++) tier = g.sample(200);
  expect(tier).toBe(0);
});

test("mobile 30fps evidence does not count as sustained jank", () => {
  const g = new QualityGovernor(1, 30);
  for (let i = 0; i < 900; i++) expect(g.sample(33.3)).toBe(1);
  for (let i = 0; i < 120; i++) g.sample(45);
  expect(g.sample(45)).toBe(0);
});

test("particle spread permutation is unique and covers every texture row", () => {
  const width = 256, height = 256, count = width * height;
  const ids = Array.from({ length: count }, (_, index) => spreadParticleId(index, count));
  expect(new Set(ids).size).toBe(count);
  expect(ids.every((id) => id >= 0 && id < count)).toBe(true);
  expect(new Set(ids.map((id) => Math.floor(id / width))).size).toBe(height);
  expect(PARTICLE_SPREAD_STEP).toBe(997);
});

test("trails spread across columns and remain attached to visible world grains at every tier", () => {
  for (const mobile of [false, true]) {
    const width = mobile ? 256 : 1024, count = mobile ? 65536 : 524288;
    for (const tier of [0, 1, 2, 3] as const) {
      const budget = settingsFor(tier, mobile).particles, segments = Math.floor(budget / 128);
      const visible = new Set(Array.from({length: budget}, (_, index) => spreadParticleId(index, count)));
      const trails = Array.from({length: segments}, (_, index) => spreadParticleId(index * TRAIL_SAMPLE_STEP, count));
      expect(new Set(trails).size).toBe(segments);
      expect(trails.every(id => visible.has(id))).toBe(true);
      expect(new Set(trails.map(id => id % width)).size).toBe(Math.min(width, segments));
    }
  }
});
