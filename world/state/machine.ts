export type Phase = "loading" | "gate" | "name" | "transition" | "land" | "finale";

export type WorldEvent =
  | { type: "LOADED" }
  | { type: "ENTER"; skipIntro: boolean }
  | { type: "RELEASE"; charge: number }
  | { type: "TRANSITION_DONE" }
  | { type: "ALL_FOUND" };

export interface WorldState {
  phase: Phase;
  breaks: number;
}

export const FULL_CHARGE_SECONDS = 1.5;

export function reduce(s: WorldState, e: WorldEvent): WorldState {
  switch (e.type) {
    case "LOADED":
      if (s.phase === "loading") return { ...s, phase: "gate" };
      break;
    case "ENTER":
      if (s.phase === "gate") {
        return { ...s, phase: e.skipIntro ? "land" : "name" };
      }
      break;
    case "RELEASE":
      if (s.phase === "name") {
        return e.charge >= FULL_CHARGE_SECONDS
          ? { ...s, phase: "transition" }
          : { ...s, breaks: s.breaks + 1 };
      }
      break;
    case "TRANSITION_DONE":
      if (s.phase === "transition") return { ...s, phase: "land" };
      break;
    case "ALL_FOUND":
      if (s.phase === "land") return { ...s, phase: "finale" };
      break;
  }

  return s;
}
