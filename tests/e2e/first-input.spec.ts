import {expect, test, type Page} from "@playwright/test";
import type {Scene} from "three";
import {chooseOpeningAudio, holdEngineDownload, skipMetalOpening, waitForMetalOpening} from "./world-entry";

test.describe.configure({timeout: 120_000});

const HERO = "**/models/adventure/explorer.glb";

async function moveToMetalName(page: Page) {
  await waitForMetalOpening(page);
  const bounds = await page.locator(".adventure-canvas canvas").boundingBox();
  if (!bounds) throw new Error("The title canvas has no bounds");
  await page.mouse.move(bounds.x + bounds.width * .34, bounds.y + bounds.height * .5);
}

test("the projected metal name keeps its viewport proportion on wider desktops", async ({page}) => {
  await page.addInitScript(() => {
    const scenes: Scene[] = [];
    const observer = new EventTarget();
    Object.defineProperty(window, "__THREE_DEVTOOLS__", {value: observer});
    observer.addEventListener("observe", event => {
      const scene = (event as CustomEvent<Scene>).detail;
      if (scene.isScene) scenes.push(scene);
    });
    Object.assign(window, {wordScale: () => scenes.flatMap(scene => {
      const word = scene.getObjectByName("ForgedWordmark");
      return word ? [word.scale.x] : [];
    })[0]});
  });
  const scale = () => page.evaluate(() => (window as unknown as {wordScale: () => number}).wordScale());
  await page.setViewportSize({width: 1600, height: 1000});
  await page.goto("/zh?replay=1");
  await waitForMetalOpening(page);
  const initial = await scale();
  expect(initial).toBeGreaterThan(0);
  await page.setViewportSize({width: 1920, height: 1000});
  await expect.poll(scale).toBeCloseTo(initial * 1920 / 1600, 4);
});

async function holdHeroRequest(page: Page) {
  let requested = false;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(HERO, async route => {
    requested = true;
    await held;
    await route.continue();
  });
  return {release, heroRequested: () => requested};
}

// Delay delivery of the real transferred buffers only for the named valley
// worker. Ordinary font, hero and render requests follow their normal paths.
async function holdLandscapeWorker(page: Page) {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (options?.name !== "basin-survey") return;
        let released = false;
        let pending: MessageEvent | undefined;
        this.addEventListener("message", event => {
          if (released) {
            document.documentElement.dataset.valleyWorker = "delivered";
            return;
          }
          event.stopImmediatePropagation();
          pending = event;
          document.documentElement.dataset.valleyWorker = "holding";
        });
        const terminate = this.terminate.bind(this);
        this.terminate = () => {
          if (!released) document.documentElement.dataset.valleyWorker = "expired";
          terminate();
        };
        window.addEventListener("release-valley-buffers", () => {
          released = true;
          if (pending) this.dispatchEvent(new MessageEvent("message", {data: pending.data}));
        }, {once: true});
      }
    };
  });
  return () => page.evaluate(() => window.dispatchEvent(new Event("release-valley-buffers")));
}

test("desktop name input can begin before the explorer model is released", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const gate = await holdHeroRequest(page);
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  const host = page.locator(".adventure-canvas");
  await waitForMetalOpening(page);
  await expect.poll(gate.heroRequested, {timeout: 30_000}).toBe(true);

  // This is the physical hold while the explorer model is still stalled.
  await page.keyboard.down("Space");
  try {
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
    await expect(page.locator(".adv-hud__mission")).toBeHidden();
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(host).toHaveAttribute("data-prologue-phase", "transit");

  // The model is still withheld while the name has already accepted input.
  gate.release();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 90_000});
  await expect(canvas).toHaveAttribute("data-position", /,/);
  const startZ = async () => Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
  const beforeWalk = await startZ();
  await page.keyboard.down("w");
  try {
    await expect.poll(startZ, {timeout: 10_000}).toBeLessThan(beforeWalk - .4);
  } finally {
    await page.keyboard.up("w");
  }
  expect(errors).toEqual([]);
});

test("the metal opening draws before the valley worker delivers its buffers", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const releaseLandscape = await holdLandscapeWorker(page);

  await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  const host = page.locator(".adventure-canvas");
  await chooseOpeningAudio(page);
  await expect(canvas).toBeVisible({timeout: 25_000});
  const canvasIdentity = await canvas.evaluate(node => {
    const value = crypto.randomUUID();
    node.setAttribute("data-test-canvas-identity", value);
    return value;
  });
  const particleIdentity = await host.getAttribute("data-particle-uuid");
  expect(particleIdentity).toBeTruthy();
  await expect(host).toHaveAttribute("data-intro-time", /\d/, {timeout: 4_000});
  await expect(page.locator("html")).toHaveAttribute("data-valley-worker", "holding");
  await expect(page.locator(".adv-hud__mission")).toBeHidden();
  await releaseLandscape();
  await expect(page.locator("html")).toHaveAttribute("data-valley-worker", "delivered");
  await waitForMetalOpening(page);
  await page.keyboard.down("Space");
  try {
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 90_000});
  await expect(canvas).toHaveAttribute("data-test-canvas-identity", canvasIdentity);
  await expect(host).toHaveAttribute("data-particle-uuid", particleIdentity!);
  const before = Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
  await page.keyboard.down("w");
  try {
    await expect.poll(
      async () => Number((await canvas.getAttribute("data-position"))!.split(",")[2]),
      {timeout: 10_000},
    ).toBeLessThan(before - .4);
  } finally {
    await page.keyboard.up("w");
  }
  expect(errors).toEqual([]);
});

test("early direct exploration waits for the hero and enters once", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const gate = await holdHeroRequest(page);
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  await skipMetalOpening(page);
  await expect(canvas).toBeVisible({timeout: 30_000});
  await expect.poll(gate.heroRequested, {timeout: 30_000}).toBe(true);
  await expect(page.locator(".adv-hud__mission")).toBeHidden();

  gate.release();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 90_000});
  await expect(page.locator(".adv-hud__mission")).toHaveCount(1);
  await expect(page.locator(".adv-ritual")).toBeHidden();
  await expect.poll(async () => page.evaluate(() => {
    try {
      const value = JSON.parse(localStorage.getItem("unknown-land:progress:v1") ?? "null");
      return value?.introSeen === true;
    } catch { return false; }
  })).toBe(true);
  await expect(canvas).toHaveAttribute("data-position", /,/);
  expect(errors).toEqual([]);
});

test("a returning visitor can enter through the normal opening before the hero is ready", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("unknown-land:progress:v1", JSON.stringify({found: ["painbomber"], introSeen: true}));
  });
  const gate = await holdHeroRequest(page);
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  const host = page.locator(".adventure-canvas");
  const entry = page.locator(".adv-ritual");
  const start = entry.getByRole("button", {name: "静音进入", exact: true});
  await expect(start).toBeEnabled({timeout: 30_000});
  await expect(entry.getByRole("button", {name: "重播序章", exact: true})).toHaveCount(0);
  await start.focus();
  await start.press("Enter");
  await expect(canvas).toBeVisible({timeout: 30_000});
  await expect.poll(gate.heroRequested, {timeout: 30_000}).toBe(true);
  await expect(host).toHaveAttribute("data-prologue-phase", "idle");
  await skipMetalOpening(page);
  await expect(page.locator(".adv-ritual")).toHaveAttribute("data-entry", "land");
  await expect(page.locator(".adv-hud__mission")).toBeHidden();

  // The opening accepts the name before the hero is available. A subsequent skip
  // must survive the outstanding download and preserve the existing ledger.
  gate.release();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 90_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);

  const player = page.locator(".adventure-canvas canvas");
  const beforeWalk = await player.getAttribute("data-position");
  await page.keyboard.down("w");
  try {
    await expect.poll(() => player.getAttribute("data-position"), {timeout: 10_000}).not.toBe(beforeWalk);
  } finally {
    await page.keyboard.up("w");
  }
  expect(errors).toEqual([]);
});

async function trackAudioContexts(page: Page) {
  await page.addInitScript(() => {
    const NativeAudioContext = window.AudioContext;
    let count = 0;
    window.AudioContext = new Proxy(NativeAudioContext, {
      construct(target, args, newTarget) {
        count += 1;
        if (count === 1) {
          document.documentElement.dataset.audioAfterEntry = String(Boolean(
            document.querySelector(".adv-ritual[data-entry], .adv-ritual__gate-choices, .adv-gravity, .adv-hud__mission"),
          ));
        }
        return Reflect.construct(target, args, newTarget);
      },
    });
    Object.defineProperty(window, "__entryAudioProbe", {value: {count: () => count}, configurable: true});
  });
}

test("a trusted Escape before the engine arrives creates one AudioContext reused by the mixer", async ({page}) => {
  await trackAudioContexts(page);
  const engine = await holdEngineDownload(page);
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  try {
    await expect.poll(engine.intercepted, {timeout: 15_000}).toBe(true);
    await skipMetalOpening(page);
    await expect(canvas).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as {__entryAudioProbe:{count:()=>number}}).__entryAudioProbe.count())).toBe(1);
    await expect(page.locator("html")).toHaveAttribute("data-audio-after-entry", "true");
  } finally {
    engine.release();
  }
  await expect(canvas).toBeVisible({timeout: 30_000});
  await expect.poll(async () => ({
    contexts: await page.evaluate(() => (window as unknown as {__entryAudioProbe:{count:()=>number}}).__entryAudioProbe.count()),
    state: await canvas.getAttribute("data-audio"),
  }), {timeout: 30_000}).toEqual({contexts: 1, state: "running"});
  await page.unrouteAll({behavior:"wait"});
});

test("rejecting asynchronous default audio output falls back to a running mixer", async ({page, browserName}) => {
  test.skip(browserName !== "chromium", "Exercises Chromium's asynchronous Web Audio output path.");
  await trackAudioContexts(page);
  await page.addInitScript(() => {
    const prototype = AudioContext.prototype as AudioContext & {setSinkId: (id: string) => Promise<void>};
    const close = prototype.close;
    const rejectedContexts = new WeakSet<AudioContext>();
    prototype.setSinkId = function (id: string) {
      rejectedContexts.add(this);
      document.documentElement.dataset.rejectedAudioOutput = id;
      return Promise.reject(new DOMException("Injected default output failure", "AbortError"));
    };
    prototype.close = async function () {
      await close.call(this);
      if (rejectedContexts.has(this)) document.documentElement.dataset.closedRejectedAudio = String(this.state === "closed");
    };
  });
  const engine = await holdEngineDownload(page);
  await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
  try {
    await expect.poll(engine.intercepted,{timeout:15_000}).toBe(true);
    await skipMetalOpening(page);
    await expect(page.locator("html")).toHaveAttribute("data-rejected-audio-output", "");
  } finally { engine.release(); }
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  await expect(page.locator("html")).toHaveAttribute("data-rejected-audio-output", "");
  await expect(page.locator("html")).toHaveAttribute("data-closed-rejected-audio", "true");
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-audio", "running");
  expect(await page.evaluate(() => (window as unknown as {__entryAudioProbe: {count: () => number}}).__entryAudioProbe.count())).toBe(2);
});

test("a silent visit defers sound until enabled in pause and resumes without movement", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("zackshi.muted","1"));
  const sounds: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/recorded-") || path.startsWith("/audio/intro/")) sounds.push(path);
  });
  await page.goto("/zh?debug=1", {waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  const canvas = page.locator(".adventure-canvas canvas");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:45_000});
  await page.keyboard.press("Escape");
  const menu = page.locator(".adv-dialog--pause");
  await expect(menu).toBeVisible();
  expect(sounds).toEqual([]);
  await menu.getByRole("button",{name:"开启声音"}).click();
  await expect(menu.getByRole("button",{name:"关闭声音"})).toBeVisible();
  await expect(canvas).toHaveAttribute("data-audio","locked");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(canvas).toHaveAttribute("data-audio","running");
  await expect.poll(() => sounds.filter(path => path.includes("recorded-rainforest"))).toHaveLength(1);
  for (const clip of ["wind", "cues"]) {
    expect(sounds.filter(path => path.includes("recorded-"+clip))).toHaveLength(1);
  }
});

test("a rejected waterfall loop retries the WAV without interrupting the spring", async ({page}) => {
  const sounds: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (/recorded-(cascades|spring-pool)\./.test(path)) sounds.push(path);
  });
  await page.route("**/recorded-cascades.*.ogg", route => route.fulfill({contentType:"audio/ogg", body:"invalid"}));
  await page.goto("/zh?debug=1", {waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:45_000});
  await expect.poll(() => sounds.filter(path => /cascades.*\.wav$/.test(path))).toHaveLength(1);
  expect(sounds.filter(path => /cascades.*\.ogg$/.test(path))).toHaveLength(1);
  expect(sounds.filter(path => /spring-pool.*\.ogg$/.test(path))).toHaveLength(1);
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-audio","running");
});

test("the sound gate unlocks one mixer reused through holding, landing and pause", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await trackAudioContexts(page);
  await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  const host = page.locator(".adventure-canvas");
  await expect(page.getByRole("button",{name:"点击进入 · 开启声音",exact:true})).toBeVisible({timeout:30_000});
  expect(await page.evaluate(() => (window as unknown as {__entryAudioProbe: {count: () => number}}).__entryAudioProbe.count())).toBe(0);
  await chooseOpeningAudio(page,false);
  await waitForMetalOpening(page);
  await page.keyboard.down("Space");
  try {
    await expect(canvas).toHaveAttribute("data-audio", "running");
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(host).toHaveAttribute("data-prologue-phase", "transit", {timeout: 10_000});
  await expect.poll(() => page.evaluate(() => (window as unknown as {__entryAudioProbe: {count: () => number}}).__entryAudioProbe.count())).toBe(1);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 60_000});
  await page.keyboard.press("Escape");
  const pause = page.getByRole("dialog", {name: /暂停探索/});
  await expect(pause).toBeVisible();
  await expect(canvas).toHaveAttribute("data-audio", "suspended");
  const before = JSON.parse((await canvas.getAttribute("data-ui-audio"))!).ticks;
  await pause.getByRole("button", {name: "重新开始", exact: true}).click();
  await expect.poll(async () => JSON.parse((await canvas.getAttribute("data-ui-audio"))!).ticks).toBeGreaterThan(before);
  await expect(canvas).toHaveAttribute("data-audio", "suspended");
  await pause.getByRole("button", {name: "取消", exact: true}).click();
  expect(errors).toEqual([]);
});

test("a quick tap returns to idle and a held name survives a drag off its letters", async ({page}) => {
  await page.goto("/zh?replay=1", {waitUntil: "domcontentloaded"});
  await moveToMetalName(page);
  const gravity = page.locator(".adv-gravity");
  await page.mouse.down();
  await page.mouse.up();
  await expect(gravity).toHaveAttribute("data-phase", "idle");
  await expect(gravity.locator(".adv-gravity__burst")).toHaveText("名字轻轻歪了一下。");

  await page.mouse.down();
  try {
    await expect(gravity).toHaveAttribute("data-phase", "charged", {timeout: 10_000});
    await page.mouse.move(24, 110, {steps: 4});
    await expect(gravity).toHaveAttribute("data-phase", "charged");
  } finally {
    await page.mouse.up();
  }
  await expect(gravity).toHaveAttribute("data-phase", "transit");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
});

test("the metal charge cancels cleanly and a full release schedules one impact", async ({page}) => {
  await page.addInitScript(() => {
    const events = {squareStarts: 0, squareStops: 0, impacts: [] as number[]};
    Object.assign(window, {metalChargeAudio: events});
    const pitches = new WeakMap<AudioParam, number>();
    const setValue = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, when) {
      pitches.set(this, value);
      return setValue.call(this, value, when);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args: Parameters<typeof start>) {
      if (this.type === "square") events.squareStarts++;
      if (pitches.get(this.frequency) === 90) {
        events.impacts.push((args[0] ?? 0) - this.context.currentTime);
      }
      return start.apply(this, args);
    };
    const stop = OscillatorNode.prototype.stop;
    OscillatorNode.prototype.stop = function (...args: Parameters<typeof stop>) {
      if (this.type === "square") events.squareStops++;
      return stop.apply(this, args);
    };
  });
  const legacyRequests: string[] = [];
  page.on("request", request => {
    if (/recorded-filings[.][^/]+[.]wav$/.test(request.url())) legacyRequests.push(request.url());
  });
  const read = () => page.evaluate(() => (window as unknown as {
    metalChargeAudio: {squareStarts: number; squareStops: number; impacts: number[]};
  }).metalChargeAudio);
  await page.goto("/en?replay=1");
  await moveToMetalName(page);
  const gravity = page.locator(".adv-gravity");

  await page.mouse.down();
  try {
    await expect(gravity).toHaveAttribute("data-phase", "charging");
    await expect.poll(async () => (await read()).squareStarts).toBe(1);
  } finally {await page.mouse.up();}
  await expect(gravity).toHaveAttribute("data-phase", "idle");
  await expect.poll(async () => (await read()).squareStops).toBe(1);
  expect((await read()).impacts).toEqual([]);

  await page.mouse.down();
  try {
    await expect(gravity).toHaveAttribute("data-phase", "charged", {timeout: 10_000});
  } finally {await page.mouse.up();}
  await expect(gravity).toHaveAttribute("data-phase", "transit");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  const result = await read();
  expect(result.squareStarts).toBe(2);
  expect(result.impacts).toHaveLength(1);
  expect(result.impacts[0]).toBeGreaterThanOrEqual(.035);
  expect(result.impacts[0]).toBeLessThanOrEqual(.05);
  expect(legacyRequests).toEqual([]);
});

test("the same opening wind crosses the stereo field and keeps mute through replay", async ({page}) => {
  await page.addInitScript(() => {
    const observed = {released:false, loops:0, pans:[] as number[]};
    Object.assign(window, {openingAirTest:observed});
    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop && (this.buffer?.duration ?? 0) > 30) observed.loops += 1;
      return originalStart.apply(this, args);
    };
    const originalPanner = AudioContext.prototype.createStereoPanner;
    AudioContext.prototype.createStereoPanner = function () {
      const stereo = originalPanner.call(this);
      const target = stereo.pan.setTargetAtTime;
      stereo.pan.setTargetAtTime = function (value, time, constant) {
        if (observed.released) observed.pans.push(value);
        return target.call(this, value, time, constant);
      };
      return stereo;
    };
  });
  type Probe = {openingAirTest:{released:boolean; loops:number; pans:number[]}};
  await page.goto("/zh?debug=1&replay=1", {waitUntil:"domcontentloaded"});
  await moveToMetalName(page);
  await page.mouse.down();
  try {
    await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase","charged",{timeout:25_000});
    await page.evaluate(() => { (window as unknown as Probe).openingAirTest.released = true; });
  } finally {
    await page.mouse.up();
  }
  const mission = page.locator(".adv-hud__mission");
  await expect(mission).toBeVisible({timeout:45_000});
  const sample = await page.evaluate(() => (window as unknown as Probe).openingAirTest);
  expect(sample.loops).toBe(1);
  expect(Math.min(...sample.pans)).toBeLessThan(-.35);
  expect(Math.max(...sample.pans)).toBeGreaterThan(.45);
  await page.getByRole("button",{name:"静音",exact:true}).click();
  await expect(page.getByRole("button",{name:"开启声音",exact:true})).toBeVisible();

  await page.reload({waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  await expect(mission).toBeVisible({timeout:40_000});
  await expect(page.getByRole("button",{name:"开启声音",exact:true})).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("zackshi.muted"))).toBe("1");
  const canvas = page.locator(".adventure-canvas canvas");
  await expect(canvas).toHaveAttribute("data-audio", "locked");
  await page.getByRole("button",{name:"开启声音",exact:true}).click();
  await expect(canvas).toHaveAttribute("data-audio", "running");
});
