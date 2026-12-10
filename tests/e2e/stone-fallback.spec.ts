import { expect, test } from "@playwright/test";
import { enterOfficialWorld } from "./world-entry";

type FormalWindow = { __world: {
  stage: {
    graphicsError(): number;
    diagnostics: { stoneTextureReady?: boolean };
  };
} };

test("blocked stone maps keep the real land playable on complete fallbacks", async ({ page }) => {
  test.setTimeout(45_000);
  const pageErrors: string[] = [];
  const blocked: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/textures/rock-01/**", async (route) => {
    blocked.push(route.request().url());
    await route.abort("blockedbyclient");
  });

  const world = await enterOfficialWorld(page, "/zh?debug=1&explore=1");
  await expect(world).toHaveAttribute("data-phase", "land");
  await expect.poll(async () => page.evaluate(() =>
    (window as unknown as FormalWindow).__world.stage.diagnostics.stoneTextureReady,
  )).toBe(false);
  expect(blocked).toHaveLength(3);
  expect(await page.getByTestId("static-world").count()).toBe(0);
  expect(await page.evaluate(() =>
    (window as unknown as FormalWindow).__world.stage.graphicsError(),
  )).toBe(0);

  await page.getByTestId("meridian-instrument").click();
  await page.locator('[data-destination="painbomber"]').click();
  const marker = world.locator('[data-landmark="painbomber"]');
  await expect(marker).toBeVisible({ timeout: 15_000 });
  await marker.click();
  const sheet = page.locator(".field-sheet[open]");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(world).toHaveAttribute("data-phase", "land");
  expect(pageErrors).toEqual([]);
});
