import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __particleDrawCount?: number;
    __captureParticles?: boolean;
    __particlePixels?: { lit: number; total: number };
  }
}

test.use({ viewport: { width: 640, height: 480 } });
test.setTimeout(90_000); // Software WebGL still simulates all 524,288 particles.

async function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /GL_INVALID|GL_OUT_OF_MEMORY/.test(message.text())) errors.push(message.text());
  });
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawArrays;
    proto.drawArrays = function (...args) {
      draw.apply(this, args);
      if (args[0] === this.POINTS) window.__particleDrawCount = args[2];
      if (window.__captureParticles && this.getParameter(this.FRAMEBUFFER_BINDING) === null) {
        const pixels = new Uint8Array(this.drawingBufferWidth * this.drawingBufferHeight * 4);
        this.readPixels(0, 0, this.drawingBufferWidth, this.drawingBufferHeight, this.RGBA, this.UNSIGNED_BYTE, pixels);
        let lit = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 64) lit++;
        }
        window.__particlePixels = { lit, total: pixels.length / 4 };
        window.__captureParticles = false;
      }
      const error = this.getError();
      if (error !== this.NO_ERROR && error !== this.CONTEXT_LOST_WEBGL) {
        console.error(`WebGL draw error: 0x${error.toString(16)}`);
      }
    };
  });
  return errors;
}

async function expectVisibleParticles(page: Page) {
  await page.evaluate(() => { delete window.__particlePixels; window.__captureParticles = true; });
  await expect.poll(() => page.evaluate(() => window.__particlePixels?.lit ?? 0)).toBeGreaterThan(100);
  const pixels = await page.evaluate(() => window.__particlePixels!);
  expect(pixels.lit).toBeLessThan(pixels.total * 0.5); // No black canvas or full-screen flash.
}

async function openParticles(page: Page) {
  const errors = await watchErrors(page);
  const response = await page.goto("/world-lab?debug=particles");
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/world-lab");
  await expect.poll(() => page.evaluate(() => window.__world?.particles?.count ?? 0)).toBe(524_288);
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(3);
  expect(await page.evaluate(() => window.__particleDrawCount)).toBe(524_288);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  await expectVisibleParticles(page);
  return errors;
}

test("GPU readback converges to both targets at the desktop particle budget", async ({ page }, testInfo) => {
  const errors = await openParticles(page);
  const results = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.pause(true);
    const results = [];
    for (const target of ["terrain", "name"] as const) {
      lab.morph(target, 1);
      lab.advance(30, 1 / 60);
      const midway = lab.measure(target);
      lab.advance(210, 1 / 60);
      results.push({ target, midway, settled: lab.measure(target) });
    }
    return results;
  });
  for (const result of results) {
    expect(result.midway.meanError).toBeGreaterThan(0.02); // A teleport cannot pass.
    expect(result.settled.finite).toBe(true);
    expect(result.settled.samples).toBe(524_288); // Every particle, not a CPU proxy/sample.
    expect(result.settled.meanError).toBeLessThan(0.005);
    expect(result.settled.maxError).toBeLessThan(0.02);
  }
  await page.getByTestId("morph-terrain").click();
  await page.evaluate(() => window.__world!.particles!.advance(240, 1 / 60));
  await expectVisibleParticles(page);
  await page.screenshot({ path: testInfo.outputPath("particles-terrain.png") });
  await testInfo.attach("gpu-error-metrics", { body: JSON.stringify(results, null, 2), contentType: "application/json" });
  expect(errors).toEqual([]);
});

test("ten seconds hidden pauses simulation; first resumed displacement is at most twice a normal frame", async ({ page }, testInfo) => {
  await page.clock.install();
  const errors = await openParticles(page);
  // Deterministic RAF timestamps exercise the real renderer visibility listener.
  // This is simulated visibility, not a claim about OS/browser background policy.
  // pauseAt must target the future on the browser clock, including driver latency.
  const browserTime = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(browserTime + 1000));
  await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.morph("terrain", 3);
    lab.setForce({ pos: [0, 0, 0], attract: 0.3, swirl: 0.6, impulse: 0.2 });
    lab.capture();
  });
  await page.clock.runFor(100);
  const normal = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.capture();
    return window.__world!.frame;
  });
  await page.clock.runFor(16);
  const normalMotion = await page.evaluate(() => window.__world!.particles!.displacement());
  expect(normalMotion.max).toBeGreaterThan(0.00001);
  expect(await page.evaluate(() => window.__world!.frame)).toBe(normal + 1);
  const before = await page.evaluate(() => {
    window.__world!.particles!.capture();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    return { frame: window.__world!.frame, elapsed: window.__world!.particles!.elapsed };
  });
  await page.clock.runFor(10_000);
  expect(await page.evaluate(() => window.__world!.frame)).toBe(before.frame);
  expect(await page.evaluate(() => window.__world!.particles!.elapsed)).toBe(before.elapsed);
  expect(await page.evaluate(() => window.__world!.particles!.displacement().max)).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(16);
  const resumed = await page.evaluate(() => ({
    frame: window.__world!.frame,
    elapsed: window.__world!.particles!.elapsed,
    motion: window.__world!.particles!.displacement(),
  }));
  expect(resumed.frame).toBe(before.frame + 1);
  expect(resumed.elapsed).toBe(before.elapsed);
  expect(resumed.motion.finite).toBe(true);
  expect(resumed.motion.max).toBeLessThanOrEqual(normalMotion.max * 2);
  await page.clock.runFor(16);
  expect(await page.evaluate(() => window.__world!.particles!.elapsed)).toBeGreaterThan(before.elapsed);
  // Independently exercise ParticleField.step's own clamp, bypassing renderer dt.
  const clamped = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.pause(true);
    lab.capture();
    lab.advance(1, 1 / 30);
    const normal = lab.displacement();
    lab.capture();
    lab.advance(1, 10);
    return { normal, stalled: lab.displacement() };
  });
  expect(clamped.stalled.finite).toBe(true);
  expect(clamped.stalled.max).toBeGreaterThan(0);
  expect(clamped.stalled.max).toBeLessThanOrEqual(clamped.normal.max * 2);
  await testInfo.attach("resume-metrics", { body: JSON.stringify({ normalMotion, resumed, clamped }), contentType: "application/json" });
  expect(errors).toEqual([]);
});

test("resizing mid-morph rebuilds both targets without resetting particles or the morph clock", async ({ page }, testInfo) => {
  const errors = await openParticles(page);
  const before = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.pause(true);
    lab.morph("terrain", 2);
    lab.advance(30, 1 / 60);
    lab.capture();
    return { generation: lab.targetGeneration, elapsed: lab.elapsed, frame: window.__world!.frame, signature: lab.targetSignature() };
  });
  await page.setViewportSize({ width: 390, height: 700 });
  await expect.poll(() => page.evaluate(() => window.__world!.particles!.targetGeneration)).toBeGreaterThan(before.generation);
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(before.frame + 3);
  const after = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    const continuity = { elapsed: lab.elapsed, target: lab.target, signature: lab.targetSignature(), displacement: lab.displacement() };
    lab.advance(270, 1 / 60);
    const terrain = lab.measure("terrain");
    lab.morph("name", 1);
    lab.advance(240, 1 / 60);
    return { continuity, terrain, name: lab.measure("name") };
  });
  expect(after.continuity.elapsed).toBe(before.elapsed);
  expect(after.continuity.target).toBe("terrain");
  expect(after.continuity.displacement.max).toBe(0);
  expect(after.continuity.signature.name).not.toBe(before.signature.name);
  expect(after.continuity.signature.terrain).not.toBe(before.signature.terrain);
  for (const metrics of [after.terrain, after.name]) {
    expect(metrics.finite).toBe(true);
    expect(metrics.meanError).toBeLessThan(0.005);
    expect(metrics.maxError).toBeLessThan(0.02);
  }
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  await expectVisibleParticles(page);
  await page.screenshot({ path: testInfo.outputPath("particles-portrait.png") });
  expect(errors).toEqual([]);
});

test("an impulse is transient and retargeting mid-morph remains continuous", async ({ page }) => {
  const errors = await openParticles(page);
  const result = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.pause(true);
    lab.setForce({ pos: [0, 0, 0], attract: 0, swirl: 0, impulse: 3 });
    lab.advance(10, 1 / 60);
    const disturbed = lab.measure("name");
    // Do not clear the force: the engine must consume the impulse itself.
    lab.advance(230, 1 / 60);
    const returned = lab.measure("name");
    lab.morph("terrain", 2);
    lab.advance(30, 1 / 60);
    lab.capture();
    lab.morph("name", 1);
    const retargetJump = lab.displacement();
    lab.advance(240, 1 / 60);
    return { disturbed, returned, retargetJump, settled: lab.measure("name") };
  });
  expect(result.disturbed.meanError).toBeGreaterThan(0.01);
  expect(result.returned.meanError).toBeLessThan(0.005);
  expect(result.retargetJump.max).toBe(0);
  expect(result.settled.finite).toBe(true);
  expect(result.settled.meanError).toBeLessThan(0.005);
  expect(errors).toEqual([]);
});

test("the particle scene survives context restoration without restarting its morph", async ({ page }) => {
  const errors = await openParticles(page);
  const before = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    lab.pause(true);
    lab.morph("terrain", 2);
    lab.advance(30, 1 / 60);
    return { frame: window.__world!.frame, elapsed: lab.elapsed };
  });
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const canvas = document.querySelector("canvas")!;
    const extension = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context");
    if (!extension) { reject(new Error("WEBGL_lose_context is required")); return; }
    window.__contextControl = extension;
    canvas.addEventListener("webglcontextlost", () => resolve(), { once: true });
    extension.loseContext();
  }));
  const stopped = await page.evaluate(() => window.__world!.frame);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__world!.frame)).toBe(stopped);
  await page.evaluate(() => window.__contextControl!.restoreContext());
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(stopped + 3);
  const restored = await page.evaluate(() => {
    const lab = window.__world!.particles!;
    const state = { elapsed: lab.elapsed, target: lab.target };
    lab.advance(270, 1 / 60);
    return { state, metrics: lab.measure("terrain") };
  });
  expect(restored.state.elapsed).toBe(before.elapsed);
  expect(restored.state.target).toBe("terrain");
  expect(restored.metrics.finite).toBe(true);
  expect(restored.metrics.meanError).toBeLessThan(0.005);
  await expectVisibleParticles(page);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the particle lab falls back cleanly without float render targets", async ({ page }) => {
  const errors = await watchErrors(page);
  await page.addInitScript(() => {
    const getExtension = WebGL2RenderingContext.prototype.getExtension as (name: string) => unknown;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === "EXT_color_buffer_float" ? null : getExtension.call(this, name);
    } as typeof WebGL2RenderingContext.prototype.getExtension;
  });
  await page.goto("/world-lab?debug=particles");
  await expect(page.getByTestId("static-world")).toBeVisible();
  expect(await page.evaluate(() => window.__world!.frame)).toBe(0);
  expect(errors).toEqual([]);
});
