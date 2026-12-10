import {test, expect} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

type FlightWindow = {__world: {stage: {
  time: number;
  readParticle(id: number): number[];
  graphicsError(): number;
  diagnostics: {
    instrument: boolean;
    instrumentFlight: number;
    instrumentBackdrop?: {width: number; height: number};
    width: number;
    height: number;
  };
}}};

test("opening the instrument pauses the journey across a resize and returns to the same world", async ({page}) => {
  test.setTimeout(65_000);
  await page.setViewportSize({width:1440,height:900});
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const world = await enterOfficialWorld(page, "/zh?debug=1&replay=1");
  const canvas = world.locator("canvas").first();
  const originalCanvas = await canvas.elementHandle();
  await canvas.focus();
  // Use a real sustained key press; a click must not synthesize a completed charge.
  await page.keyboard.down("Space");
  await expect(world).toHaveAttribute("data-charged", "true", {timeout:8000});
  await page.keyboard.up("Space");
  await expect(world).toHaveAttribute("data-phase", "transition");
  await page.waitForTimeout(1400);

  const toggle = page.getByTestId("meridian-instrument");
  await toggle.click();
  const paused = await page.evaluate(() => {
    const stage=(window as unknown as FlightWindow).__world.stage;
    return {time:stage.time,point:stage.readParticle(1024)};
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as FlightWindow).__world.stage.diagnostics.instrumentFlight)).toBe(1);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(() => page.evaluate(() => {
    const d=(window as unknown as FlightWindow).__world.stage.diagnostics;
    return Boolean(d.instrumentBackdrop && d.instrumentBackdrop.width===d.width && d.instrumentBackdrop.height===d.height && d.height>d.width);
  })).toBe(true);
  const resized = await page.evaluate(() => {
    const stage=(window as unknown as FlightWindow).__world.stage;
    return {time:stage.time,point:stage.readParticle(1024),error:stage.graphicsError()};
  });
  expect(resized.time).toBe(paused.time);
  expect(Math.hypot(...resized.point.map((value,index)=>value-paused.point[index]))).toBeLessThan(.0001);
  expect(resized.error).toBe(0);
  expect(await originalCanvas!.evaluate(element=>element.isConnected)).toBe(true);

  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect.poll(() => page.evaluate(() => (window as unknown as FlightWindow).__world.stage.diagnostics.instrument)).toBe(false);
  const resumed = await page.evaluate(() => {
    const stage=(window as unknown as FlightWindow).__world.stage;
    return {time:stage.time,diagnostics:stage.diagnostics,error:stage.graphicsError()};
  });
  expect(resumed.time).toBeLessThan(paused.time+.8);
  expect(resumed.diagnostics.instrument).toBe(false);
  expect(resumed.diagnostics.instrumentBackdrop).toBeUndefined();
  expect(resumed.error).toBe(0);

  // Dismissing before expansion completes must release the snapshot as well.
  await toggle.click();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(world).toHaveAttribute("data-phase", "land", {timeout:40_000});
  expect(await originalCanvas!.evaluate(element=>element.isConnected)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as FlightWindow).__world.stage.graphicsError())).toBe(0);
  expect(errors).toEqual([]);
});
