import {expect, test} from "@playwright/test";
import {skipMetalOpening} from "./world-entry";

for (const missingHDR of [false, true]) {
  test(missingHDR ? "missing HDR builds the studio light and permits walking" : "loaded HDR permits walking without building the studio light", async ({page}) => {
    test.setTimeout(90_000);
    const hdrPath = "/textures/landscape.hdr";
    const pageErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    // A missing prepared atlas should fall back to HDR, then to the studio.
    await page.route("**/textures/landscape-pmrem-v1.bin.gz", route => route.fulfill({status: 404, body: ""}));
    if (missingHDR) await page.route("**" + hdrPath, route => route.fulfill({status: 404, body: ""}));
    const response = page.waitForResponse(r => new URL(r.url()).pathname === hdrPath);
    await page.goto("/zh?debug=1", {waitUntil: "domcontentloaded"});
    await skipMetalOpening(page);
    expect((await response).status()).toBe(missingHDR ? 404 : 200);
    const canvas = page.locator(".adventure-canvas canvas");
    await expect(canvas).toBeVisible();
    const loadingReady = async () => page.locator(".adventure-canvas").evaluate(host => {
      try {
        const diagnostics = JSON.parse((host as HTMLElement).dataset.loadingDiagnostics ?? "{}");
        return diagnostics.events?.some((event: {stage?: string}) => event.stage === "ready") === true;
      } catch { return false; }
    });
    await expect.poll(loadingReady, {timeout: 60_000, intervals: [100, 250, 500]}).toBe(true);

    const steps = await page.locator(".adventure-canvas").evaluate(host => {
      const diagnostics = JSON.parse((host as HTMLElement).dataset.loadingDiagnostics!);
      return diagnostics.events.map((event: {stage: string}) => event.stage) as string[];
    });
    expect(steps).toContain("ready");
    expect(steps.filter(stage => stage === "studio-lighting-ready")).toHaveLength(missingHDR ? 1 : 0);
    await expect(page.locator(".adv-hud__mission")).toBeVisible();
    await expect(canvas).toHaveAttribute("data-position", /,/);
    const playerZ = async () => Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
    const start = await playerZ();
    await canvas.focus();
    await page.keyboard.down("w");
    try {
      await expect.poll(playerZ).toBeLessThan(start - .5);
    } finally {
      await page.keyboard.up("w");
    }
    expect(pageErrors).toEqual([]);
  });
}

test("the world opens if the driver never reports parallel shader completion", async ({page}) => {
  const graphicsErrors: string[] = [];
  page.on("pageerror", error => graphicsErrors.push(error.message));
  page.on("console", message => {
    if (/WebGLProgram|GL_INVALID|GL_OUT_OF_MEMORY/.test(message.text())) graphicsErrors.push(message.text());
  });
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const getProgramParameter = proto.getProgramParameter;
    proto.getProgramParameter = function(program, parameter) {
      // Suppress the completion hint while keeping the real link and draw paths.
      if (parameter === 0x91B1) return false;
      return getProgramParameter.call(this, program, parameter);
    };
  });
  await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
  const supported = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const parallel = gl?.getExtension("KHR_parallel_shader_compile");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(parallel);
  });
  test.skip(!supported, "Requires the parallel shader compile extension");
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 24_000});
  await expect(page.locator(".adventure-canvas")).toHaveAttribute("data-loading-diagnostics", /prepare-compile-using-draw/);
  const canvas = page.locator(".adventure-canvas canvas");
  await expect(canvas).toHaveAttribute("data-position", /,/);
  const positionZ = async () => Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
  const start = await positionZ();
  await page.keyboard.down("w");
  try { await expect.poll(positionZ).toBeLessThan(start - .5); }
  finally { await page.keyboard.up("w"); }
  expect(graphicsErrors).toEqual([]);
});
