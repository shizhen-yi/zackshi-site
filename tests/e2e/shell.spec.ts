import {test,expect} from "@playwright/test";

test("the server-rendered calibration survives delayed hydration without flashing the directory", async ({page}) => {
  test.setTimeout(45_000);
  let releaseScripts!: () => void;
  const scriptsReady = new Promise<void>(resolve => {releaseScripts = resolve;});
  await page.route("**/_next/static/**/*.js", async route => {
    await scriptsReady;
    await route.continue();
  });
  try {
    await page.goto("/zh?original=1&replay=1", {waitUntil:"commit"});
    const ritual = page.locator(".arrival-ritual");
    await expect(ritual).toBeVisible();
    await expect(ritual.locator("button")).toBeDisabled();
    await expect(page.locator(".directory")).toBeHidden();
    const original = await ritual.elementHandle();
    releaseScripts();
    await expect(ritual.locator("button")).toBeEnabled({timeout:30_000});
    expect(await original!.evaluate(element => element.isConnected)).toBe(true);
    await expect(ritual).toHaveCount(1);
    await expect(page.locator(".directory")).toBeHidden();
  } finally {
    releaseScripts();
  }
});

for(const locale of ["zh","en"]){
 test(locale+" homepage remains readable with reduced motion and without WebGL",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:390,height:750});
  const response=await page.goto("/"+locale+"?original=1");
  const html = await response!.text();
  for (const item of ["PainBomber","VirtualPad","zhiji","zackshizhenyi@gmail.com"]) expect(html.toLowerCase()).toContain(item.toLowerCase());
  await expect(page.getByTestId("static-world").getByText("VirtualPad",{exact:false}).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({width:1440,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  await page.addInitScript(()=>{HTMLCanvasElement.prototype.getContext=()=>null;});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.reload();
  await expect(page.locator(".atlas")).toHaveAttribute("data-phase","static");
 });
}

test("keeps the stage choices in the HTML and falls back cleanly without WebGL", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (kind: string, ...args: unknown[]) {
        if (kind === "webgl2" || kind === "webgl" || kind === "experimental-webgl") return null;
        return Reflect.apply(original as unknown as (...values: unknown[]) => unknown, this, [kind, ...args]);
      },
    });
  });
  const response = await page.goto("/zh?original=1&replay=1");
  expect(await response!.text()).toContain('data-stage="ash"');
  await expect(page.getByTestId("static-world")).toBeVisible();
  await expect(page.getByTestId("stage-switcher")).toBeVisible();
});
