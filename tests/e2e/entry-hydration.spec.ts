import {expect, test} from "@playwright/test";
import {holdEngineDownload, skipMetalOpening, waitForMetalOpening} from "./world-entry";

test.describe.configure({timeout: 90_000});

const isFullResolutionTexture = (path: string) =>
  path.endsWith(".ktx") || /(?:^|[_./-])(?:hd|2k|4k)(?:[_./-]|$)/.test(path);

test("the entry gate prepares the world before requesting its full-resolution textures", async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem("zackshi.quality", "high"));
  const worldRequests: string[] = [];
  page.on("request", request => worldRequests.push(new URL(request.url()).pathname.toLowerCase()));

  await page.goto("/zh?replay=1", {waitUntil: "domcontentloaded"});
  const host = await waitForMetalOpening(page);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect(worldRequests).toContain("/textures/landscape-pmrem-v1.bin.gz");
  expect(worldRequests).not.toContain("/textures/landscape.hdr");
  expect(worldRequests).toContain("/models/adventure/explorer.glb");
  const fullTextureRequests = () => worldRequests.filter(isFullResolutionTexture).length;
  expect(fullTextureRequests()).toBe(0);

  await page.keyboard.down("Space");
  try {
    await expect(host).toHaveAttribute("data-prologue-phase", "charged", {timeout: 10_000});
    expect(fullTextureRequests()).toBe(0);
  } finally {
    await page.keyboard.up("Space");
  }
  await expect.poll(fullTextureRequests, {timeout: 30_000}).toBeGreaterThan(0);
});

test("desktop without ASTC keeps auto entry light and upgrades all original textures on High", async ({page}) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const getExtension: (name: string) => unknown = gl.getExtension;
    gl.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === "WEBGL_compressed_texture_astc" ? null : getExtension.call(this, name);
    } as typeof gl.getExtension;
  });
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  await expect.poll(() => requests.filter(path => path.includes("/shrine-stone-")).length).toBe(2);
  expect(requests.filter(isFullResolutionTexture)).toEqual([]);

  await page.keyboard.press("Escape");
  await page.getByRole("radio", {name: "高", exact: true}).check();
  await expect.poll(async () => {
    const raw = await page.locator(".adventure-canvas").getAttribute("data-texture-streaming");
    return JSON.parse(raw ?? "{}").completed;
  }, {timeout: 45_000}).toBe(12);
  expect(new Set(requests.filter(path => path.includes("_2k"))).size).toBe(12);
});

test("a slow world engine leaves the gate in its loading state until the opening is ready", async ({page}) => {
  const typeface = page.waitForResponse(response =>
    new URL(response.url()).pathname === "/fonts/atlas-forge-serif.ttf" && response.ok());
  const gate = await holdEngineDownload(page);
  await page.goto("/zh?replay=1", {waitUntil: "domcontentloaded"});
  const loading = page.locator(".adv-ritual");
  try {
    await expect.poll(gate.intercepted, {timeout: 15_000}).toBe(true);
    await typeface;
    await expect(loading).toHaveAttribute("data-enter-gate", "true");
    await expect(loading.locator(".adv-ritual__gate-choices")).toHaveCount(0);
    await expect(loading.getByRole("progressbar", {name: "场景加载"})).toBeVisible();
    await expect(loading.locator("[data-loading-percent]")).toContainText(/\d+%/);
    await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
    await expect(page.locator(".adv-title-tools").getByRole("link", {name: "文字版"})).toBeVisible();
    await expect(loading.getByRole("button", {name: "查看作品"})).toBeEnabled();
    await expect(loading.getByRole("button",{name:"开始",exact:true})).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(loading).toHaveAttribute("data-enter-gate", "true");
  } finally {
    gate.release();
  }
  await expect(loading.getByRole("button",{name:"开始",exact:true})).toBeVisible({timeout:30_000});
  await expect(loading.locator(".adv-ritual__loading-readout")).toBeHidden();
  await expect(loading.locator(".adv-ritual__orb")).toHaveCount(0);
  await expect(page.locator(".adventure-canvas")).not.toHaveAttribute("data-intro-time", /\d/);
  await waitForMetalOpening(page);
  await expect(loading).toBeHidden();
});

for (const locale of ["zh", "en"] as const) {
  test(`shared projects work without loading the valley or claiming a beacon (${locale})`, async ({page}) => {
    const zh = locale === "zh";
    const models: string[] = [];
    page.on("request", r=>{ if (/\.(glb|hdr|ktx2)(\?|$)/.test(r.url())) models.push(r.url()); });
    await page.goto(`/${locale}?project=zhiji&debug=1`, {waitUntil:"domcontentloaded"});
    const work = page.locator("dialog.adv-dialog--project");
    await expect(work.getByRole("heading",{name:/Zhiji/})).toBeVisible();
    await work.getByRole("button",{name:zh?"拆成日程":"Make a schedule"}).click();
    await expect(work.getByRole("status")).toContainText(/09:00.*15:00/);
    const afternoon=work.getByRole("button",{name:/15:00/});
    await afternoon.press("Enter");
    await expect(work.locator(".adv-note [data-active=true]")).toContainText(zh?"下午三点":"3 pm");
    const contact=work.getByRole("button",{name:zh?"联系 Zack":"Contact Zack"});
    await contact.press("Enter");
    const card=page.locator(".adv-dialog--about");
    await expect(card.locator('a[href^="mailto:"]')).toHaveAttribute("href","mailto:zackshizhenyi@gmail.com");
    if(zh)await page.keyboard.press("Escape");
    else await card.getByRole("button",{name:"Back to Zhiji"}).click();
    await expect(contact).toBeFocused();
    await expect(afternoon).toHaveAttribute("aria-pressed","true");
    await expect(work.getByRole("status")).toContainText(/09:00.*15:00/);
    await expect(page).toHaveURL(/project=zhiji/);
    await work.getByRole("button",{name:"VirtualPad"}).click();
    await expect(page).toHaveURL(/project=virtualpad/);
    await expect(work.locator("a[data-visit-project]")).toHaveAttribute("href",/\/VirtualPad$/);
    await page.reload({waitUntil:"domcontentloaded"});
    await expect(work.getByRole("heading",{name:"VirtualPad"})).toBeVisible();
    await expect(work.locator(".adv-story-fragment")).toHaveCount(0);
    await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
    expect(await page.evaluate(()=>"__THREE__" in window)).toBe(false);
    expect(models).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`/${locale}?debug=1`);
    await expect(page.locator(".adv-ritual [data-work]")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".adv-progress small")).toContainText("0 / 3",{timeout:45_000});
    expect(await page.evaluate(()=>"__THREE__" in window)).toBe(true);
  });

  test(`offline desktop entry keeps the projects readable and retries after reconnecting (${locale})`, async ({context, page}) => {
    const gate = await holdEngineDownload(page);
    await page.goto(`/${locale}?debug=1&replay=1`, {waitUntil: "domcontentloaded"});
    const canvas = page.locator(".adventure-canvas canvas");
    const fallback = page.locator(".adv-text-fallback");
    try {
      await expect.poll(gate.intercepted, {timeout: 15_000}).toBe(true);
      await expect(canvas).toHaveCount(0);
      await context.setOffline(true);
      gate.disconnect();
      await expect(fallback.getByRole("alert")).toHaveText(locale === "zh"
        ? "网络已断开。你可以先阅读作品，联网后再重试 3D 世界。"
        : "You're offline. You can read the projects now and retry the 3D world when you're back online.",
      {timeout: 30_000});
      for (const project of ["PainBomber", "VirtualPad", "zhiji-public"]) {
        await expect(fallback.locator(`a[href$="/${project}"]`).first()).toBeVisible();
      }
    } finally {
      gate.release();
      await context.setOffline(false);
    }

    await fallback.getByRole("button", {name: /进入动态 3D 世界|ENTER THE ANIMATED 3D WORLD/}).click();
    await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 35_000});
    await expect(fallback).toBeHidden();
    const readZ = async () => Number((await canvas.getAttribute("data-position"))?.split(",")[2]);
    await expect.poll(readZ).not.toBeNaN();
    const startingZ = await readZ();
    await page.keyboard.down("w");
    try {
      await expect.poll(readZ).toBeLessThan(startingZ - 1);
    } finally {
      await page.keyboard.up("w");
    }
  });
}

test("a private reminder and two rounds of co-op work from a project link without entering the valley", async ({page})=>{
  const task="Sketch the falls at dusk";
  const leaks:string[]=[];
  page.on("request",r=>{
    if(decodeURI(r.url()).includes(task) || r.postData()?.includes(task))leaks.push(r.method());
  });
  await page.goto("/en?project=painbomber");
  const work=page.locator(".adv-dialog--project");
  const input=work.getByRole("textbox",{name:"Your task"});
  await input.fill(task);
  await input.press("Enter");
  const cancel=work.getByRole("button",{name:"Cancel"});
  await expect(cancel).toBeFocused();
  await cancel.press("Enter");
  await expect(input).toHaveValue(task);
  await input.press("Enter");
  await expect(work.getByRole("button",{name:"Back to work"})).toBeVisible();
  await expect(work.getByRole("status")).toContainText(task);
  await work.getByRole("button",{name:"VirtualPad"}).click();
  const track=work.locator(".adv-sample-track");
  await page.keyboard.press("ArrowRight");
  await expect(track).toHaveAccessibleName(/position 4 .*ray at 1/);
  await page.keyboard.press("a");
  await page.keyboard.press("a");
  const next=work.getByRole("button",{name:/Next gate/});
  await next.press("Enter");
  await expect(work.locator(".adv-duet")).toBeFocused();
  for(const key of ["a","ArrowLeft","a","ArrowLeft"])await page.keyboard.press(key);
  await expect(next).toBeVisible();
  await expect(track).toHaveAccessibleName(/position 2 .*ray at 2, gate at 2/);
  await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain(task);
  expect(leaks).toEqual([]);
});

test("the pause menu keeps projects accessible after leaving the minimal title", async ({page}) => {
  await page.goto("/zh?replay=1", {waitUntil:"domcontentloaded"});
  await expect(page.locator(".adv-begin")).toBeVisible({timeout:45_000});
  await page.keyboard.press("Enter");
  await expect(page.locator(".adventure-canvas")).toHaveAttribute("data-opening-presented", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:30_000});
  await page.keyboard.press("Escape");
  const pause = page.getByRole("dialog", {name:/暂停探索/});
  await pause.getByRole("button", {name:"查看作品"}).click();
  await expect(page.locator(".adv-dialog--project")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
});
