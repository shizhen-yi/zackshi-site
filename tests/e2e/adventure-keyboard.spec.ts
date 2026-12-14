import {expect, test, type Page} from "@playwright/test";
import type {BufferGeometry, Points, ShaderMaterial, WebGLRenderer} from "three";
import {chooseOpeningAudio, skipMetalOpening, waitForMetalOpening} from "./world-entry";

test.describe.configure({timeout: 90_000});

async function tabTo(page: Page, selector: string, tabKey: string) {
  for (let i = 0; i < 16; i += 1) {
    await page.keyboard.press(tabKey);
    if (await page.locator(selector).evaluate(element => element === document.activeElement).catch(() => false)) return;
  }
  throw new Error(`Could not reach ${selector} with natural Tab`);
}

// macOS WebKit includes buttons and links in its extended tab traversal.
const desktopTab = (browserName: string) =>
  browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";

test("the entry gate gives the canvas keyboard focus and continues into exploration", async ({page, browserName}) => {
  const tabKey = desktopTab(browserName);
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  const canvas = page.locator(".adventure-canvas canvas");
  // The name first appears on the original, interactive WebGL canvas.
  await expect(page.locator(".adv-begin")).toBeVisible({timeout:45_000});
  await expect(page.locator("#adv-ritual-heading")).toHaveCSS("clip-path", "inset(50%)");
  const host = await waitForMetalOpening(page);
  await expect(page.locator(".adv-gravity__caption strong")).toHaveText("按住名字，打开图册。");
  await expect(page.locator(".adv-gravity__caption kbd")).toHaveText("SPACE");
  await expect(canvas).toBeFocused();
  await expect(canvas).toHaveAttribute("aria-describedby", "adv-name-input");
  await page.keyboard.down("Space");
  try {
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
  } finally { await page.keyboard.up("Space"); }
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  const player = page.locator(".adventure-canvas canvas");
  const before = await player.getAttribute("data-position");
  await page.keyboard.down("w");
  try { await expect.poll(() => player.getAttribute("data-position"), {timeout: 10_000}).not.toBe(before); } finally { await page.keyboard.up("w"); }
  const callLogTrigger = page.getByRole("button", {name: "查看灯塔通联记录"});
  const atlas = page.locator("dialog.adv-dialog--map");
  await page.keyboard.press(tabKey);
  await expect(callLogTrigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(atlas).toBeVisible();
  await expect(atlas.locator(".adv-call-log[open] summary")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(atlas).not.toBeVisible();
  await expect(callLogTrigger).toBeFocused();

  await page.keyboard.press(tabKey);
  await expect(page.locator(".adv-compass")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(atlas).toBeVisible();
  const notes=atlas.getByRole("button",{name:"打开 Zack Shi 个人档案"});
  await notes.press("Enter");
  const heading=atlas.locator(".adv-atlas-archive").getByRole("heading",{name:"旅人手记",exact:true});
  await expect(heading).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(heading).toHaveCount(0);
  await expect(atlas).toBeVisible();
  await expect(notes).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(atlas).not.toBeVisible();
  await expect(page.locator(".adv-compass")).toBeFocused();
});

test("keyboard entry and returning continue both hand focus to the explored world", async ({page, browserName}) => {
  const canvas = page.locator(".adventure-canvas canvas");
  await page.goto("/en", {waitUntil: "domcontentloaded"});
  await expect(page.locator(".adv-ritual")).toHaveAttribute("data-hydrated", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 30_000});
  await expect(canvas).toBeFocused();

  // Continue waits for the explorer, even with a saved journal.
  const model = "**/models/adventure/explorer.glb";
  let releaseHero!: () => void;
  const heroReady = new Promise<void>(resolve => { releaseHero = resolve; });
  await page.route(model, async route => { await heroReady; await route.continue(); });
  try {
    await page.reload({waitUntil: "domcontentloaded"});
    await expect(page.getByRole("progressbar")).toBeVisible();
    await expect(page.locator(".adv-ritual__orb")).toHaveCount(0);
  } finally {
    releaseHero();
  }
  await expect(page.getByRole("button", {name: "Continue the expedition"})).toBeVisible({timeout:45_000});
  await tabTo(page, ".adv-ritual__orb", desktopTab(browserName));
  await page.keyboard.press("Enter");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 30_000});
  await expect(canvas).toBeFocused();
  await page.unroute(model);

  // A saved expedition waits at the opening until the visitor chooses.
  await page.reload({waitUntil: "domcontentloaded"});
  await expect(page.locator(".adv-ritual__loading-readout")).toHaveAttribute("data-loading-percent", "100", {timeout: 30_000});
  await expect(page.locator(".adv-hud__mission")).toHaveCount(0);
  const entry = page.locator(".adv-ritual");
  await expect(entry.getByRole("button", {name: "Replay prologue", exact: true})).toHaveCount(0);
  await expect(entry.getByRole("button", {name: "Start", exact: true})).toBeVisible();
  await tabTo(page, ".adv-begin", desktopTab(browserName));
  await page.keyboard.press("Enter");
  await expect(page.locator(".adventure-canvas")).toHaveAttribute("data-opening-presented", "true", {timeout: 20_000});
  await expect(canvas).toBeFocused();
});

test("a direction key can still move the explorer when WebKit targets a just-closed dialog", async ({page}) => {
  await page.goto("/zh?debug=1", {waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:45_000});
  await page.keyboard.press("Escape");
  const dialog=page.locator("dialog.adv-dialog--pause");
  const canvas=page.locator(".adventure-canvas canvas");
  await expect(dialog).toBeVisible();
  await expect(canvas).toHaveAttribute("data-paused","true");
  await dialog.getByRole("button",{name:"继续探索",exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(canvas).toHaveAttribute("data-paused","false");
  const before=await canvas.getAttribute("data-position");
  // WebKit sometimes keeps the native dialog as the keyboard event target
  // for one frame after close, before the canvas receives focus.
  await dialog.dispatchEvent("keydown",{key:"w",code:"KeyW",bubbles:true});
  try{
    await expect.poll(()=>canvas.getAttribute("data-position"),{timeout:3000}).not.toBe(before);
  }finally{
    await dialog.dispatchEvent("keyup",{key:"w",code:"KeyW",bubbles:true});
  }
});

test("a held direction carries through landing and a released direction does not", async ({page}) => {
  await page.addInitScript(() => {
    const state = {progress:0};
    Object.assign(window, {arrivalInputProof:state});
    const signal = new EventTarget();
    Object.defineProperty(window, "__THREE_DEVTOOLS__", {value:signal});
    signal.addEventListener("observe", event => {
      const renderer = (event as CustomEvent<WebGLRenderer & {isWebGLRenderer?: boolean}>).detail;
      if (!renderer?.isWebGLRenderer) return;
      const render = renderer.render;
      renderer.render = function(scene, camera) {
        const field = scene.getObjectByName("ExpeditionParticleField") as Points<BufferGeometry, ShaderMaterial> | undefined;
        if (field?.material.uniforms.uMode.value === 1) state.progress = field.material.uniforms.uProgress.value;
        return render.call(this, scene, camera);
      };
    });
  });
  await page.goto("/zh?debug=1&replay=1", {waitUntil:"domcontentloaded"});
  const host = await waitForMetalOpening(page);
  const position = async () => {
    const values = await host.locator("canvas").getAttribute("data-position");
    return values?.split(",").map(Number) ?? [];
  };
  const start = await position();
  expect(start).toHaveLength(3);
  await page.keyboard.down("Space");
  try {
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout:15_000});
  } finally { await page.keyboard.up("Space"); }
  await page.waitForFunction(() => {
    const proof = (window as Window & {arrivalInputProof?: {progress:number}}).arrivalInputProof;
    return (proof?.progress ?? 0) >= .57;
  });
  await page.keyboard.press("ArrowRight");
  await page.keyboard.down("KeyW");
  try {
    await page.waitForFunction(() => {
      const proof = (window as Window & {arrivalInputProof?: {progress:number}}).arrivalInputProof;
      return (proof?.progress ?? 0) >= .82;
    });
    expect(await position()).toEqual(start);
    await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:12_000});
    await expect.poll(async () => start[2] - (await position())[2], {timeout:1_500}).toBeGreaterThan(.12);
    expect(Math.abs((await position())[0] - start[0])).toBeLessThan(.02);
  } finally { await page.keyboard.up("KeyW"); }
});

for (const [releaseDuringShot, description] of [
  [false, "an early physical hold after the gate transfers to the metal name"],
  [true, "releasing during the opening shot cancels the queued physical hold"],
] as const) {
  test(description, async ({page}) => {
    const host = page.locator(".adventure-canvas");
    await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
    await chooseOpeningAudio(page,true);
    await expect(host).toHaveAttribute("data-intro-time", /\d/, {timeout:20_000});
    await expect(host).not.toHaveAttribute("data-intro-interactive", "");
    await page.keyboard.down("Space");
    try {
      if (releaseDuringShot) {
        await page.keyboard.up("Space");
        await waitForMetalOpening(page);
        await expect(host).toHaveAttribute("data-prologue-phase", "idle");
        await page.keyboard.down("Space");
      }
      await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
    } finally {
      await page.keyboard.up("Space");
    }
    await expect(host).toHaveAttribute("data-prologue-phase", "transit");
  });
}
