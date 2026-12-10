import {test, expect} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

test("the meridian flies to each work and the map opens its real project link", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await enterOfficialWorld(page);
  const instrument = page.getByTestId("meridian-instrument");
  const world = page.getByTestId("world-stage");
  const canvas = world.locator("canvas").first();
  const canvasIdentity = await canvas.elementHandle();
  for (const [id, repo] of [["painbomber", "PainBomber"], ["zhiji", "zhiji-public"], ["virtualpad", "VirtualPad"]]) {
    await instrument.click();
    await page.locator(`[data-destination="${id}"]`).click();
    await expect(world).toHaveAttribute("data-phase", "land");
    const marker = world.locator(`[data-landmark="${id}"]`);
    await expect(marker).toBeVisible({timeout: 12_000});
    await marker.click();
    const sheet = page.locator(".field-sheet[open]");
    await expect(sheet.getByRole("link", {name:/GitHub/})).toHaveAttribute("href", "https://github.com/shizhen-yi/" + repo);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
  expect(await canvasIdentity!.evaluate(el => el.isConnected)).toBe(true);
  await page.goto("/zh?original=1");
  await expect(world).toHaveAttribute("data-phase", "land");
  await instrument.click();
  await expect(page.locator("[data-destination][data-found=true]")).toHaveCount(3);
  expect(errors).toEqual([]);
});
