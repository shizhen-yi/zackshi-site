import {test, expect} from "@playwright/test";

type NameFontSample = {text: string; font: string; loaded: boolean};

async function installNameFontProbe(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const samples: NameFontSample[] = [];
    (window as Window & {__nameFontSamples?: NameFontSample[]}).__nameFontSamples = samples;
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text: string, ...args: [number, number, number?]) {
      if (text === "ZACK SHI" || text === "ZACK" || text === "SHI") {
        samples.push({
          text,
          font: this.font,
          loaded: document.fonts.check('700 12px "IBM Plex Sans"'),
        });
      }
      return original.call(this, text, ...args);
    };
  });
}

async function samples(page: import("@playwright/test").Page): Promise<NameFontSample[]> {
  return page.evaluate(() => (window as Window & {__nameFontSamples?: NameFontSample[]}).__nameFontSamples ?? []);
}

test.describe("self-hosted name font timing", () => {
  test("does not sample fallback glyphs while bold font is delayed", async ({page}) => {
    let release!: () => void;
    const released = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/fonts/ibm-plex-sans-bold.woff2", route => released.then(() => route.continue()));
    await installNameFontProbe(page);
    const fontRequested=page.waitForRequest("**/fonts/ibm-plex-sans-bold.woff2");
    await page.goto("/zh?original=1&replay=1", {waitUntil: "domcontentloaded"});
    await fontRequested;
    await expect(page.locator(".arrival-ritual__trigger")).toBeVisible();
    await page.waitForTimeout(750);
    expect(await samples(page)).toEqual([]);
    await expect(page.getByTestId("static-world")).toBeHidden();

    release();
    const entry = page.locator(".arrival-ritual__trigger");
    await expect(entry).toBeEnabled({timeout: 15_000});
    await expect.poll(async () => (await samples(page)).length).toBe(3);
    const captured = await samples(page);
    expect(captured.map(sample=>sample.text)).toEqual(["ZACK SHI","ZACK","SHI"]);
    expect(captured.every(sample => sample.loaded && /^(?:700|bold)\s/.test(sample.font) && sample.font.includes("IBM Plex Sans"))).toBe(true);
    await page.unroute("**/fonts/ibm-plex-sans-bold.woff2");
  });

  test("falls back to the static world when bold font loading fails", async ({page}) => {
    await page.route("**/fonts/ibm-plex-sans-bold.woff2", route => route.abort());
    await page.goto("/zh?original=1&replay=1", {waitUntil: "domcontentloaded"});
    const fallback = page.getByTestId("static-world");
    await expect(fallback).toBeVisible({timeout: 15_000});
    await expect(fallback).toContainText("PainBomber");
  });
});
