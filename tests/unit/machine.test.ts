import { expect, test } from "vitest";
import { reduce } from "../../world/state/machine";

test("short release stays on name and counts a break", () => {
  expect(reduce({ phase: "name", breaks: 0 }, { type: "RELEASE", charge: 0.4 }))
    .toEqual({ phase: "name", breaks: 1 });
});
test("full charge starts the transition", () => {
  expect(reduce({ phase: "name", breaks: 2 }, { type: "RELEASE", charge: 1.5 }).phase).toBe("transition");
});
test("returning visitor skips to land", () => {
  expect(reduce({ phase: "gate", breaks: 0 }, { type: "ENTER", skipIntro: true }).phase).toBe("land");
});
test("release during transition is ignored", () => {
  const s = { phase: "transition" as const, breaks: 1 };
  expect(reduce(s, { type: "RELEASE", charge: 1.5 })).toEqual(s);
});
test("all found moves land to finale only", () => {
  expect(reduce({ phase: "land", breaks: 0 }, { type: "ALL_FOUND" }).phase).toBe("finale");
  expect(reduce({ phase: "name", breaks: 0 }, { type: "ALL_FOUND" }).phase).toBe("name");
});
