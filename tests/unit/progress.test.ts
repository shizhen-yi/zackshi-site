import { afterEach, describe, expect, test, vi } from "vitest";
import { createProgress } from "../../world/state/progress";

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key); },
    setItem: (key, value) => { items.set(key, value); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("createProgress", () => {
  test("starts empty and remembers discoveries and intro in memory without storage", () => {
    vi.stubGlobal("window", undefined);
    const progress = createProgress();
    expect(progress.found()).toEqual(new Set());
    expect(progress.introSeen()).toBe(false);
    progress.markFound("painbomber");
    progress.markFound("painbomber");
    progress.markIntroSeen();
    expect(progress.found()).toEqual(new Set(["painbomber"]));
    expect(progress.introSeen()).toBe(true);
    expect(createProgress().found()).toEqual(new Set());
    expect(createProgress().introSeen()).toBe(false);
  });

  test("persists markFound and intro through a new instance using the same storage", () => {
    const storage = memoryStorage();
    const first = createProgress(storage);
    first.markFound("painbomber");
    first.markIntroSeen();

    const second = createProgress(storage);
    expect(second.found()).toEqual(new Set(["painbomber"]));
    expect(second.introSeen()).toBe(true);
    second.markFound("zhiji");
    second.markFound("zhiji");

    const third = createProgress(storage);
    expect(third.found()).toEqual(new Set(["painbomber", "zhiji"]));
    expect(third.introSeen()).toBe(true);
  });

  test("restores an old v1 record without finaleSeen and preserves it when finale is marked", () => {
    const storage = memoryStorage();
    storage.setItem("unknown-land:progress:v1", JSON.stringify({found: ["painbomber"], introSeen: true}));
    const restored = createProgress(storage);
    expect(restored.found()).toEqual(new Set(["painbomber"]));
    expect(restored.introSeen()).toBe(true);
    expect(restored.finaleSeen()).toBe(false);
    expect(restored.openingCallReceived()).toBe(false);
    expect(restored.firstReplyReceived()).toBe(false);

    restored.markFinaleSeen();
    const next = createProgress(storage);
    expect(next.found()).toEqual(new Set(["painbomber"]));
    expect(next.introSeen()).toBe(true);
    expect(next.finaleSeen()).toBe(true);
  });

  test("persists finaleSeen independently from later discoveries", () => {
    const storage = memoryStorage();
    const progress = createProgress(storage);
    progress.markFinaleSeen();
    progress.markFound("virtualpad");
    const restored = createProgress(storage);
    expect(restored.finaleSeen()).toBe(true);
    expect(restored.found()).toEqual(new Set(["virtualpad"]));
  });

  test("restores the first call and reply separately and rejects an old reply after reset", () => {
    const storage = memoryStorage();
    const explorer = createProgress(storage);
    explorer.markIntroSeen(true);
    const relaunch = createProgress(storage);
    expect(relaunch.introSeen()).toBe(true);
    expect(relaunch.openingCallReceived()).toBe(true);
    expect(relaunch.firstReplyReceived()).toBe(false);

    relaunch.markFirstReply();
    const next = createProgress(storage);
    expect(next.openingCallReceived()).toBe(true);
    expect(next.firstReplyReceived()).toBe(true);
    next.reset();
    next.markIntroSeen();
    expect(relaunch.markFirstReply()).toBe(false);
    const restarted = createProgress(storage);
    expect(restarted.introSeen()).toBe(true);
    expect(restarted.openingCallReceived()).toBe(false);
    expect(restarted.firstReplyReceived()).toBe(false);
    restarted.markFirstReply();
    expect(createProgress(storage).firstReplyReceived()).toBe(true);
  });

  test.each(["read", "write", "both"])("keeps in-memory progress when storage throws on %s", (failure) => {
    const storage = memoryStorage();
    if (failure !== "write") {
      storage.getItem = () => { throw new Error("Storage access denied"); };
    }
    if (failure !== "read") {
      storage.setItem = () => { throw new Error("Storage quota exceeded"); };
    }

    expect(() => {
      const progress = createProgress(storage);
      expect(progress.found()).toEqual(new Set());
      expect(progress.introSeen()).toBe(false);
      progress.markFound("virtualpad");
      progress.markIntroSeen();
      expect(progress.found()).toEqual(new Set(["virtualpad"]));
      expect(progress.introSeen()).toBe(true);
    }).not.toThrow();
  });

  test.each([
    "{broken json",
    "null",
    "[]",
    "42",
    '{"found":"painbomber","introSeen":true}',
    '{"found":["painbomber",42],"introSeen":true}',
    '{"found":["painbomber"],"introSeen":"true"}',
  ])("treats corrupt or invalid stored data as no progress: %s", (raw) => {
    const storage = memoryStorage();
    const writtenKeys = new Set<string>();
    const write = storage.setItem;
    storage.setItem = (key, value) => { writtenKeys.add(key); write(key, value); };
    const first = createProgress(storage);
    first.markFound("painbomber");
    first.markIntroSeen();
    expect(writtenKeys.size).toBeGreaterThan(0);
    for (const key of writtenKeys) write(key, raw);

    const restored = createProgress(storage);
    expect(restored.found()).toEqual(new Set());
    expect(restored.introSeen()).toBe(false);
    restored.markFound("zhiji");
    expect(createProgress(storage).found()).toEqual(new Set(["zhiji"]));
  });

  test("returns snapshots so callers cannot change stored discoveries through found()", () => {
    const storage = memoryStorage();
    const progress = createProgress(storage);
    progress.markFound("painbomber");
    const snapshot = progress.found();
    snapshot.clear();
    snapshot.add("zhiji");
    expect(progress.found()).toEqual(new Set(["painbomber"]));
    expect(createProgress(storage).found()).toEqual(new Set(["painbomber"]));
  });

  test("uses browser localStorage by default", () => {
    const storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    createProgress().markFound("zhiji");
    createProgress().markIntroSeen();
    expect(createProgress().found()).toEqual(new Set(["zhiji"]));
    expect(createProgress().introSeen()).toBe(true);
  });

  test("falls back to memory when accessing window.localStorage itself throws", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage { throw new Error("Storage access denied"); },
    });
    const progress = createProgress();
    progress.markFound("zhiji");
    progress.markIntroSeen();
    expect(progress.found()).toEqual(new Set(["zhiji"]));
    expect(progress.introSeen()).toBe(true);
  });
  const view = {x: 14, z: -3, yaw: .5, pitch: .2, zoom: 7, facing: -.1};

  test("tabs remember separate views, share discoveries and respect a remote restart", () => {
    const shared = memoryStorage(), left = memoryStorage(), right = memoryStorage();
    const tab = (session: Storage) => {
      vi.stubGlobal("window", {localStorage: shared, sessionStorage: session});
      return createProgress();
    };
    const a = tab(left);
    a.markIntroSeen();
    a.markFound("painbomber");
    a.saveGroundView(view);
    const b = tab(right);
    expect(b.groundView()).toEqual(view);
    b.markFound("zhiji");
    const next = {...view, x: -10, yaw: 1};
    b.saveGroundView(next);
    const reloaded = tab(left);
    expect(reloaded.groundView()).toEqual(view);
    expect(reloaded.found()).toEqual(new Set(["painbomber","zhiji"]));
    reloaded.saveGroundView(view);
    expect(tab(right).groundView()).toEqual(next);
    expect(tab(memoryStorage()).groundView()).toEqual(next);
    b.reset();
    b.markIntroSeen();
    expect(tab(left).groundView()).toBeUndefined();
  });

  test("a corrupt or unavailable tab save falls back to the shared walk", () => {
    const shared = memoryStorage(), session = memoryStorage();
    vi.stubGlobal("window", {localStorage: shared, sessionStorage: session});
    const a = createProgress();
    a.markIntroSeen();
    a.saveGroundView(view);
    session.setItem("unknown-land:progress:footing:v1", "{");
    expect(createProgress().groundView()).toEqual(view);
    session.setItem = () => { throw new Error("quota"); };
    const next = {...view, zoom: 4};
    a.saveGroundView(next);
    vi.stubGlobal("window", {localStorage: shared, get sessionStorage() { throw new Error("denied"); }});
    expect(createProgress().groundView()).toEqual(next);
  });

  test("a saved view belongs to its expedition and does not move another tab", () => {
    const storage = memoryStorage();
    const a = createProgress(storage);
    a.markIntroSeen();
    a.saveGroundView(view);
    const b = createProgress(storage);
    expect(b.groundView()).toEqual(view);
    const next = {...view, x: -10};
    b.saveGroundView(next);
    a.saveGroundView(view); // A second pagehide from the idle page.
    expect(createProgress(storage).groundView()).toEqual(next);
    a.reset();
    a.markIntroSeen();
    b.saveGroundView({...view, z: 5});
    expect(createProgress(storage).groundView()).toBeUndefined();
    a.saveGroundView(view);
    expect(createProgress(storage).groundView()).toEqual(view);
  });

  test("keeps both Twin Falls and its return point, dropping a damaged upper view alone", () => {
    const storage=memoryStorage(), progress=createProgress(storage);
    progress.markIntroSeen();
    const lookout={...view,x:1.5,z:-121,yaw:0};
    progress.saveGroundView({...view,lookout});
    expect(createProgress(storage).groundView()).toEqual({...view,lookout});
    progress.saveGroundView({...view,lookout:{...lookout,pitch:NaN}});
    expect(createProgress(storage).groundView()).toEqual(view);
    progress.reset();
    expect(createProgress(storage).groundView()).toBeUndefined();
  });

  test("invalid or unavailable footings never invalidate the journal", () => {
    const storage = memoryStorage();
    const progress = createProgress(storage);
    progress.markIntroSeen();
    progress.markFound("zhiji");
    for (const broken of ["{", "null", "{}", JSON.stringify({...view, x: "14"})]) {
      storage.setItem("unknown-land:progress:footing:v1", broken);
      expect(progress.groundView()).toBeUndefined();
    }
    const write = storage.setItem;
    storage.setItem = () => { throw new Error("quota"); };
    progress.saveGroundView(view);
    storage.setItem = write;
    progress.markFound("painbomber");
    expect(createProgress(storage).found()).toEqual(new Set(["zhiji", "painbomber"]));
  });

  test("new expedition resets discoveries and ending across reloads", () => {
    const storage = memoryStorage();
    const progress = createProgress(storage);
    progress.markFound("zhiji"); progress.markIntroSeen(); progress.markFinaleSeen();
    progress.reset();
    const restored = createProgress(storage);
    expect(restored.found().size).toBe(0);
    expect(restored.introSeen()).toBe(false);
    expect(restored.finaleSeen()).toBe(false);
  });

  test("independent pages keep both marks even when a stale snapshot wins the last write", () => {
    const storage = memoryStorage();
    storage.setItem("unknown-land:progress:v1", JSON.stringify({found:["virtualpad"], introSeen:true}));
    const a = createProgress(storage), b = createProgress(storage);
    const write = storage.setItem;
    let interleave = true;
    storage.setItem = (key, value) => {
      if (key === "unknown-land:progress:v1" && interleave) {
        interleave = false;
        b.markFound("zhiji");
        b.markFinaleSeen();
      }
      write(key, value);
    };
    a.markFound("painbomber");
    const restored = createProgress(storage);
    expect(restored.found()).toEqual(new Set(["virtualpad", "painbomber", "zhiji"]));
    expect(restored.introSeen()).toBe(true);
    expect(restored.finaleSeen()).toBe(true);
    expect(new Set(JSON.parse(storage.getItem("unknown-land:progress:v1")!).found)).toEqual(restored.found());
  });

  test("a reset that interleaves with the old save protects the new expedition", () => {
    const storage = memoryStorage();
    const a = createProgress(storage), b = createProgress(storage), stale = createProgress(storage);
    const write = storage.setItem;
    let interleave = true;
    storage.setItem = (key, value) => {
      if (key === "unknown-land:progress:v1" && interleave) {
        interleave = false;
        b.reset();
        b.markFound("zhiji");
      }
      write(key, value);
    };
    expect(a.markFound("painbomber")).toBe(false);
    expect(createProgress(storage).found()).toEqual(new Set(["zhiji"]));
    expect(stale.markFinaleSeen()).toBe(false);
    expect(JSON.parse(storage.getItem("unknown-land:progress:v1")!).found).toEqual(["zhiji"]);
    expect(createProgress(storage).finaleSeen()).toBe(false);
    a.markFound("virtualpad");
    expect(createProgress(storage).found()).toEqual(new Set(["zhiji", "virtualpad"]));
  });

});
