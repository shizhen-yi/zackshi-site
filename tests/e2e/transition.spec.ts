import { expect, test, type Page } from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

async function worldCanvas(page: Page) {
  const host = page.getByTestId("world-stage");
  await expect(host).toBeVisible();
  const canvas = host.locator("canvas").first();
  await expect(canvas).toBeVisible();
  return { host, canvas };
}

test.describe("formal direct scene", () => {
  test("short release returns to the name without entering the descent", async ({ page }) => {
    await enterOfficialWorld(page, "/zh?replay=1&debug=1");
    const { host, canvas } = await worldCanvas(page);
    await expect(host).toHaveAttribute("data-phase", "name");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.up();
    await expect(host).toHaveAttribute("data-phase", "name");
  });

  test("full release reaches land after a mid-transition resize", async ({ page }) => {
    test.setTimeout(105_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1000, height: 680 });
    await enterOfficialWorld(page, "/en?replay=1&debug=1");
    const { host, canvas } = await worldCanvas(page);
    await expect(host).toHaveAttribute("data-phase", "name");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await expect(host).toHaveAttribute("data-charged", "true", { timeout: 10_000 });
    await page.mouse.up();
    await expect(host).toHaveAttribute("data-phase", "transition");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(host).toHaveAttribute("data-phase", "land", { timeout: 85_000 });
    expect(errors).toEqual([]);
  });
});

test.describe("comparison direction studies", () => {
  test("comparison route embeds the three original studies and selects explicitly", async ({ page }) => {
    await page.goto("/zh?stage=star&replay=1");
    const row = page.getByTestId("stage-switcher");
    await expect(row).toBeVisible();
    const frame = page.locator('iframe[data-testid="native-stage"]');
    await expect(frame).toHaveAttribute("src", /\/atlas\/stages\/star\.html\?embed=1/);

    for (const stage of ["ash", "metal", "star"]) {
      await row.locator(`[data-stage="${stage}"]`).click();
      await expect(row.locator(`[data-stage="${stage}"]`)).toHaveAttribute("aria-pressed", "true");
      await expect(frame).toHaveAttribute("src", new RegExp(`/atlas/stages/${stage}\\.html\\?embed=1`));
    }
  });
});
