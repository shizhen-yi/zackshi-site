import { describe, expect, test, vi } from "vitest";
import en from "../../messages/en.json";
import zh from "../../messages/zh.json";
import { landmarks, nearestUndiscovered, type Landmark } from "../../world/content";
import { railPose, type Vec3 } from "../../world/core/rail";

const neutral = { x: 0, y: 0 };
const samples = 2000;
const stops: { id: Landmark["id"]; railT: number; position: Vec3 }[] = [
  { id: "painbomber", railT: 4 / 18, position: [35, 12, -50] },
  { id: "zhiji", railT: 9 / 18, position: [185, 26, -95] },
  { id: "virtualpad", railT: 14 / 18, position: [45, 10, 100] },
];

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function direction(from: Vec3, to: Vec3): Vec3 {
  const length = distance(from, to);
  expect(length).toBeGreaterThan(0);
  return [
    (to[0] - from[0]) / length,
    (to[1] - from[1]) / length,
    (to[2] - from[2]) / length,
  ];
}

function angle(a: Vec3, b: Vec3): number {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

describe("landmarks", () => {
  test("exports the three landmarks in flight order at their authored rail times", () => {
    expect(landmarks.map(({ id, railT }) => ({ id, railT })))
      .toEqual(stops.map(({ id, railT }) => ({ id, railT })));
  });

  test.each(stops)("uses the matching Chinese and English project href for $id", ({ id }) => {
    const landmark = landmarks.find((entry) => entry.id === id)!;
    expect(landmark).toBeDefined();
    for (const messages of [zh, en]) {
      const project = messages.projects.openSource.items.find(
        (item) => item.image === `/images/projects/${id}-icon.png`,
      );
      expect(project).toBeDefined();
      expect(landmark.href).toBe(project?.href);
    }
  });

  test("matches projects after reordering and reads changed hrefs from Chinese messages", async () => {
    const items = [...zh.projects.openSource.items].reverse().map((item, index) => ({
      ...item,
      href: `/updated-project-${index}`,
    }));
    vi.resetModules();
    vi.doMock("../../messages/zh.json", () => ({
      default: { ...zh, projects: { ...zh.projects, openSource: { ...zh.projects.openSource, items } } },
    }));
    try {
      const content = await import("../../world/content");
      expect(content.landmarks.map(({ id }) => id)).toEqual(stops.map(({ id }) => id));
      for (const landmark of content.landmarks) {
        const project = items.find((item) => item.image === `/images/projects/${landmark.id}-icon.png`);
        expect(landmark.href).toBe(project?.href);
      }
    } finally {
      vi.doUnmock("../../messages/zh.json");
      vi.resetModules();
    }
  });

  test.each(stops)("throws during module load if $id is missing from Chinese messages", async ({ id }) => {
    const items = zh.projects.openSource.items.filter(
      (item) => item.image !== `/images/projects/${id}-icon.png`,
    );
    vi.resetModules();
    vi.doMock("../../messages/zh.json", () => ({
      default: { ...zh, projects: { ...zh.projects, openSource: { ...zh.projects.openSource, items } } },
    }));
    try {
      await expect(import("../../world/content")).rejects.toThrow(`Missing project "${id}"`);
    } finally {
      vi.doUnmock("../../messages/zh.json");
      vi.resetModules();
    }
  });
});

describe("railPose", () => {
  test("joins the end of the rail to its start", () => {
    expect(distance(railPose(0, neutral).eye, railPose(0.9999, neutral).eye))
      .toBeLessThan(0.15);
  });

  test("has continuous position, flight direction and view direction over 2000 samples, including wrap", () => {
    const poses = Array.from({ length: samples }, (_, i) => railPose(i / samples, neutral));
    for (let i = 0; i < samples; i++) {
      const previous = poses[(i + samples - 1) % samples];
      const current = poses[i];
      const next = poses[(i + 1) % samples];

      expect([...current.eye, ...current.target].every(Number.isFinite)).toBe(true);
      // Under one world unit and two degrees per step, also across the seam.
      expect(distance(current.eye, next.eye)).toBeLessThan(1);
      expect(angle(direction(previous.eye, current.eye), direction(current.eye, next.eye)))
        .toBeLessThan(Math.PI / 90);
      expect(angle(direction(current.eye, current.target), direction(next.eye, next.target)))
        .toBeLessThan(Math.PI / 90);
    }
  });

  test.each(stops)("passes through $id's rail position without position or direction jumps", ({ id, position }) => {
    const landmark = landmarks.find((entry) => entry.id === id)!;
    expect(landmark).toBeDefined();
    expect(distance(railPose(landmark.railT, neutral).eye, position)).toBeLessThan(1e-6);

    // Sample both sides of the exact landmark time, including the control-point join.
    const poses = Array.from({ length: 11 }, (_, i) => railPose(landmark.railT + (i - 5) / samples, neutral));
    for (let i = 1; i < poses.length - 1; i++) {
      const previous = poses[i - 1];
      const current = poses[i];
      const next = poses[i + 1];
      expect(distance(current.eye, next.eye)).toBeLessThan(1);
      expect(distance(current.target, next.target)).toBeLessThan(1);
      expect(angle(direction(previous.eye, current.eye), direction(current.eye, next.eye)))
        .toBeLessThan(Math.PI / 90);
      expect(angle(direction(current.eye, current.target), direction(next.eye, next.target)))
        .toBeLessThan(Math.PI / 90);
    }
  });

  test("wraps forward and backward travel without clamping at either endpoint", () => {
    for (const t of [-2.15, -0.15, 0, 0.15, 1, 2.15]) {
      const wrapped = ((t % 1) + 1) % 1;
      const actual = railPose(t, neutral);
      const expected = railPose(wrapped, neutral);
      expect(distance(actual.eye, expected.eye)).toBeLessThan(1e-9);
      expect(distance(actual.target, expected.target)).toBeLessThan(1e-9);
    }
  });

  test("keeps look input within a small range even for large pointer offsets", () => {
    for (let i = 0; i < samples; i++) {
      const t = i / samples;
      const base = railPose(t, neutral);
      for (const look of [{ x: 1, y: 1 }, { x: -1, y: -1 }, { x: 1e6, y: -1e6 }]) {
        const pose = railPose(t, look);
        expect(pose.eye).toEqual(base.eye);
        // At most 15 degrees of combined yaw and pitch, with fixed focus distance.
        expect(angle(direction(base.eye, base.target), direction(pose.eye, pose.target)))
          .toBeLessThanOrEqual(Math.PI / 12);
        expect(distance(pose.eye, pose.target)).toBeCloseTo(distance(base.eye, base.target), 10);
        expect(distance(pose.target, base.target)).toBeLessThanOrEqual(5);
      }
    }

    const base = railPose(0.3, neutral);
    expect(railPose(0.3, { x: 1, y: 0 }).target).not.toEqual(base.target);
    expect(railPose(0.3, { x: 0, y: 1 }).target).not.toEqual(base.target);
    expect(railPose(0.3, { x: 1e6, y: -1e6 }))
      .toEqual(railPose(0.3, { x: 1, y: -1 }));
  });

  test("composes long low passes and a distinct ridge crossing", () => {
    const heights = Array.from({ length: samples }, (_, i) => railPose(i / samples, neutral).eye[1]);
    expect(heights.filter((height) => height < 15).length).toBeGreaterThan(samples / 2);
    expect(Math.max(...heights)).toBeGreaterThan(40);
    expect(Math.min(...heights)).toBeGreaterThan(5);
  });
});

describe("nearestUndiscovered", () => {
  const all: Landmark[] = [
    { id: "painbomber", railT: 0.02, href: "/painbomber" },
    { id: "zhiji", railT: 0.4, href: "/zhiji" },
    { id: "virtualpad", railT: 0.8, href: "/virtualpad" },
  ];

  test("returns null when all landmarks have been discovered", () => {
    expect(nearestUndiscovered(0, new Set(all.map(({ id }) => id)), all)).toBeNull();
    expect(nearestUndiscovered(0, new Set(), [])).toBeNull();
  });

  test("uses the shortest circular distance, including backward travel and wrap", () => {
    expect(nearestUndiscovered(0.99, new Set(), all)).toBe(all[0]);
    expect(nearestUndiscovered(0.85, new Set(), all)).toBe(all[2]);
    expect(nearestUndiscovered(0.4, new Set(), all)).toBe(all[1]);
    expect(nearestUndiscovered(-0.01, new Set(), all)).toBe(all[0]);
    expect(nearestUndiscovered(2.99, new Set(), all)).toBe(all[0]);
  });

  test("skips found landmarks without changing the caller's collection or set", () => {
    const found = new Set(["painbomber"]);
    const before = all.map((landmark) => ({ ...landmark }));
    expect(nearestUndiscovered(0.99, found, all)).toBe(all[2]);
    expect(found).toEqual(new Set(["painbomber"]));
    expect(all).toEqual(before);
  });

  test("resolves an equal-distance tie in input order", () => {
    const tied = [{ ...all[0], railT: 0.25 }, { ...all[1], railT: 0.75 }];
    expect(nearestUndiscovered(0, new Set(), tied)).toBe(tied[0]);
  });
});
