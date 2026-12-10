import {expect, test} from "@playwright/test";
import {waitForMetalOpening} from "./world-entry";

const metalTypeface = "**/fonts/atlas-forge-serif.ttf";
const mission = ".adventure-root.is-explore .adv-hud__mission";

test.describe.configure({timeout:90_000});
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("zackshi.muted","1"));
});

test("a missing opening typeface keeps the archive readable and permits direct retry", async ({page}) => {
  await page.route(metalTypeface, route => route.fulfill({status:503, body:"Font temporarily unavailable"}));
  await page.goto("/zh?replay=1", {waitUntil:"domcontentloaded"});
  const fallback = page.locator(".adventure-root.is-text .adv-text-fallback");
  await expect(fallback.getByRole("alert")).toContainText("金属序章资源暂时无法加载", {timeout:30_000});
  await expect(fallback.locator('a[href$="/VirtualPad"]').first()).toBeVisible();
  await fallback.getByRole("button", {name:/进入动态 3D 世界/}).click();
  await expect(page.locator(mission)).toBeVisible({timeout:40_000});
});

test("an unresponsive opening font is cancelled and the visitor can recover the valley and replay", async ({page}) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => {release = resolve;});
  await page.route(metalTypeface, async route => {
    await pending;
    await route.abort().catch(() => {});
  }, {times: 1});
  const cancelled = page.waitForEvent("requestfailed", {
    predicate: request => request.url().endsWith("/fonts/atlas-forge-serif.ttf"),
    timeout: 25_000,
  });
  try {
    await page.goto("/zh?replay=1", {waitUntil:"domcontentloaded"});
    const fallback = page.locator(".adventure-root.is-text .adv-text-fallback");
    const [request] = await Promise.all([
      cancelled,
      expect(fallback.getByRole("alert")).toContainText("金属序章资源暂时无法加载", {timeout:25_000}),
    ]);
    expect(request.failure()?.errorText).toBeTruthy();
    await expect(fallback.locator('a[href$="/VirtualPad"]').first()).toBeVisible();
    await fallback.getByRole("button", {name:/进入动态 3D 世界/}).click();
  } finally {
    release();
  }
  await expect(page.locator(mission)).toBeVisible({timeout:40_000});
  await page.keyboard.press("Escape");
  await page.getByRole("button", {name:"重播序章", exact:true}).click();
  await waitForMetalOpening(page);
});

test("Escape keeps entering the valley when a pending opening typeface later fails", async ({page}) => {
  let complete!: () => void;
  const release = new Promise<void>(resolve => {complete=resolve;});
  await page.route(metalTypeface, async route => {
    await release;
    await route.fulfill({status:503, body:"Font temporarily unavailable"});
  });
  await page.goto("/zh?replay=1", {waitUntil:"domcontentloaded"});
  try {
    await expect(page.locator(".adv-ritual")).toHaveAttribute("data-hydrated","true");
    await page.keyboard.press("Escape");
    await expect(page.locator(".adv-ritual")).toHaveAttribute("data-entry","land");
  } finally {
    complete();
  }
  await expect(page.locator(mission)).toBeVisible({timeout:40_000});
});

test("a returning player keeps the journal even when the opening typeface fails", async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem("unknown-land:progress:v1",JSON.stringify({found:["virtualpad"],introSeen:true,run:"v1"}));
  });
  await page.route(metalTypeface, route => route.fulfill({status:503, body:"Font temporarily unavailable"}));
  await page.goto("/zh", {waitUntil:"domcontentloaded"});
  await page.getByRole("button", {name: "继续探索翡翠星谷", exact: true}).click();
  await expect(page.locator(mission)).toBeVisible({timeout:40_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
});
