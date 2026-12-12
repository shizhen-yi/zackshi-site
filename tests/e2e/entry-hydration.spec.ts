import {expect, test} from "@playwright/test";
import {holdEngineDownload, waitForMetalOpening} from "./world-entry";

test.describe.configure({timeout: 90_000});

const isFullResolutionTexture = (path: string) =>
  path.startsWith("/textures/ground-gpu/") || /(?:^|[_./-])(?:hd|2k|4k)(?:[_./-]|$)/.test(path);

test("the entry gate prepares the world before requesting its full-resolution textures", async ({page}) => {
  const worldRequests: string[] = [];
  page.on("request", request => worldRequests.push(new URL(request.url()).pathname.toLowerCase()));

  await page.goto("/zh?replay=1", {waitUntil: "domcontentloaded"});
  const host = await waitForMetalOpening(page);
  await expect(page.locator(".adv-ritual__loading")).toHaveText(/^100%/, {timeout: 45_000});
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
    await expect(loading.locator(".adv-ritual__gate-light")).toBeVisible();
    await expect(loading.getByRole("progressbar", {name: "场景加载"})).toBeVisible();
    await expect(loading.locator("[data-loading-percent]")).toContainText(/\d+%/);
    await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
    await expect(page.locator(".adv-title-tools").getByRole("link", {name: "文字版"})).toBeVisible();
    await expect(loading.getByRole("button", {name: "查看作品"})).toBeEnabled();
    await expect(loading.getByRole("button",{name:"点击进入 · 开启声音",exact:true})).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(loading).toHaveAttribute("data-enter-gate", "true");
  } finally {
    gate.release();
  }
  await expect(loading.getByRole("button",{name:"静音进入",exact:true})).toBeVisible({timeout:30_000});
  await expect(page.locator(".adventure-canvas")).not.toHaveAttribute("data-intro-time", /\d/);
  await waitForMetalOpening(page);
  await expect(loading).toBeHidden();
});

for (const locale of ["zh", "en"] as const) {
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
