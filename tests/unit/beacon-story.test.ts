import {describe, expect, it} from "vitest";
import {BEACON_STORIES, completeBeaconCall, fieldCall, reassembledBeaconCall, storyMission} from "../../world/adventure/beacon-story";
import {nextObjective} from "../../world/adventure/navigation";
import {SPAWN} from "../../world/adventure/terrain";

describe("beacon story", () => {
  it("keeps one call fragment for each real workbench", () => {
    expect(BEACON_STORIES.map(story => story.id)).toEqual(["painbomber", "zhiji", "virtualpad"]);
    for (const story of BEACON_STORIES) {
      expect(story.zh.call.length).toBeGreaterThan(8);
      expect(story.en.call.length).toBeGreaterThan(8);
    }
  });

  it("names the same missing station as the compass, independent of call order", () => {
    expect(storyMission(nextObjective(SPAWN, []), "zh")).toBe("前往双界控制台");
    expect(storyMission(nextObjective(SPAWN, ["zhiji"]), "zh")).toBe("前往双界控制台");
    expect(storyMission(nextObjective(SPAWN, ["painbomber", "virtualpad"]), "en")).toContain("MEMORY ARCHIVE");
    expect(storyMission(nextObjective(SPAWN, ["virtualpad", "zhiji"]), "en")).toContain("ECHO CHAMBER");
    const beacon = nextObjective(SPAWN, ["painbomber", "zhiji", "virtualpad"]);
    expect(storyMission(beacon, "zh")).toBe("三段记录已集齐 · 前往归途灯塔。");
    expect(storyMission(beacon, "en")).toBe("Three recordings recovered · reach THE RETURN BEACON.");
  });

  it("completes the call without replacing the existing contact ending", () => {
    expect(fieldCall("zh").incoming).toContain("北岸的灯灭了");
    expect(fieldCall("en").reply).toContain("Your compass");
    expect(reassembledBeaconCall("zh")).toContain("把灯重新点亮");
    expect(reassembledBeaconCall("en")).toContain("relight the beacon");
    expect(completeBeaconCall("zh")).toContain("线路已经接通");
    expect(completeBeaconCall("en")).toContain("line is open");
  });
});
