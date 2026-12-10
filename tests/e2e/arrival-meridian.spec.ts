import {test, expect} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

test("arrival ritual requires readiness, then a real long press reaches land", async ({page}) => {
  test.setTimeout(105_000);
  const world = await enterOfficialWorld(page);
  const canvas = world.locator("canvas").first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect(world).toHaveAttribute("data-charged", "true", {timeout: 8_000});
  await page.mouse.up();
  await expect(world).toHaveAttribute("data-phase", "transition");
  await expect(world).toHaveAttribute("data-phase", "land", {timeout: 85_000});
});

test("meridian archive and dialog close preserve one world canvas and focus", async ({page}) => {
  test.setTimeout(105_000);
  const world = await enterOfficialWorld(page);
  const canvas = world.locator("canvas").first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect(world).toHaveAttribute("data-charged", "true", {timeout: 8_000});
  await page.mouse.up();
  await expect(world).toHaveAttribute("data-phase", "land", {timeout: 85_000});

  const canvasHandle = await canvas.elementHandle();
  const toggle = page.getByTestId("meridian-instrument");
  await toggle.click();
  const dialog = page.locator("dialog.meridian-overlay[open]");
  await expect(dialog).toHaveCount(1);
  expect(await canvasHandle!.evaluate(element => element.isConnected)).toBe(true);

  await dialog.locator(".dial-index").click();
  await expect(dialog).toHaveClass(/archive-open/);
  await expect(dialog.getByRole("link", {name:/GitHub|GitHub/}).first()).toBeVisible();
  await expect(dialog.locator(".wechat-id")).toHaveText("Jay_sz1");
  await expect(dialog.getByRole("button", {name:/复制微信号|Copy WeChat ID/})).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(1);
  await expect(dialog).not.toHaveClass(/archive-open/);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(toggle).toBeFocused({timeout: 1_500});

  await page.keyboard.press("Enter");
  await expect(page.locator("dialog.meridian-overlay[open]")).toHaveCount(1);
});
