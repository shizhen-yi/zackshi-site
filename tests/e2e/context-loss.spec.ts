import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __contextControl?: WEBGL_lose_context;
    __captureWorld?: boolean;
    __worldPixels?: { lit: number; total: number };
  }
}

test.use({ viewport: { width: 640, height: 480 } });

async function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /GL_INVALID|GL_OUT_OF_MEMORY|GL_INVALID_FRAMEBUFFER/.test(message.text())) {
      errors.push(message.text());
    }
  });
  // WebGL errors need not produce console.error. Check the actual error queue
  // after every draw; never drain it in the renderer to hide an invalid command.
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawArrays;
    proto.drawArrays = function (...args) {
      draw.apply(this, args);
      // Read inside the composite draw: preserveDrawingBuffer is deliberately
      // false, so a later read could inspect a discarded default framebuffer.
      if (window.__captureWorld && this.getParameter(this.FRAMEBUFFER_BINDING) === null) {
        const pixels = new Uint8Array(this.drawingBufferWidth * this.drawingBufferHeight * 4);
        this.readPixels(0, 0, this.drawingBufferWidth, this.drawingBufferHeight,
          this.RGBA, this.UNSIGNED_BYTE, pixels);
        let lit = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 64) lit++;
        }
        window.__worldPixels = { lit, total: pixels.length / 4 };
        window.__captureWorld = false;
      }
      const error = this.getError();
      if (error !== this.NO_ERROR && error !== this.CONTEXT_LOST_WEBGL) {
        console.error(`WebGL draw error: 0x${error.toString(16)}`);
      }
    };
    const drawInstanced = proto.drawArraysInstanced;
    proto.drawArraysInstanced = function (...args) {
      drawInstanced.apply(this, args);
      const error = this.getError();
      if (error !== this.NO_ERROR && error !== this.CONTEXT_LOST_WEBGL) {
        console.error(`WebGL instanced draw error: 0x${error.toString(16)}`);
      }
    };
  });
  return errors;
}

async function expectRenderedScene(page: Page) {
  await page.evaluate(() => {
    delete window.__worldPixels;
    window.__captureWorld = true;
  });
  await expect.poll(() => page.evaluate(() => window.__worldPixels?.lit ?? 0)).toBeGreaterThan(100);
  const pixels = await page.evaluate(() => window.__worldPixels!);
  expect(pixels.lit).toBeLessThan(pixels.total * 0.15); // No black frame or full-screen flash.
}

async function openLab(page: Page) {
  const response = await page.goto("/world-lab");
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/world-lab");
  await expect.poll(() => page.evaluate(() => window.__world?.frame ?? 0)).toBeGreaterThan(3);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  await expectRenderedScene(page);
}

async function loseContext(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const canvas = document.querySelector("canvas")!;
    const gl = canvas.getContext("webgl2")!;
    const extension = gl.getExtension("WEBGL_lose_context");
    if (!extension) { reject(new Error("WEBGL_lose_context is required for this test")); return; }
    window.__contextControl = extension;
    canvas.addEventListener("webglcontextlost", () => resolve(), { once: true });
    extension.loseContext();
  }));
}

test("restores the context and resumes frames without console or WebGL errors", async ({ page }, testInfo) => {
  const errors = await watchErrors(page);
  await openLab(page);
  for (let cycle = 0; cycle < 2; cycle++) {
    await loseContext(page);
    const stopped = await page.evaluate(() => window.__world!.frame);
    await page.waitForTimeout(200); // Prove the counter stops while the context is lost.
    expect(await page.evaluate(() => window.__world!.frame)).toBe(stopped);
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const canvas = document.querySelector("canvas")!;
      const extension = window.__contextControl;
      if (!extension) { reject(new Error("Restore extension unavailable")); return; }
      canvas.addEventListener("webglcontextrestored", () => resolve(), { once: true });
      extension.restoreContext();
    }));
    await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(stopped + 3);
    await expectRenderedScene(page);
  }
  // Wait past the recovery deadline: a stale timer must not kill a restored scene.
  await page.waitForTimeout(5_100);
  const frame = await page.evaluate(() => window.__world!.frame);
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(frame);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("restored.png") });
  expect(errors).toEqual([]);
});

test("an unrecovered context switches to the static world", async ({ page }) => {
  const errors = await watchErrors(page);
  await openLab(page);
  await loseContext(page);
  const stopped = await page.evaluate(() => window.__world!.frame);
  await expect(page.getByTestId("static-world")).toBeVisible({ timeout: 8_000 });
  expect(await page.evaluate(() => window.__world!.frame)).toBe(stopped);
  expect(errors).toEqual([]);
});

test("8-bit targets render and survive resize and restoration without float support", async ({ page }, testInfo) => {
  const errors = await watchErrors(page);
  await page.addInitScript(() => {
    const getExtension = WebGL2RenderingContext.prototype.getExtension as (name: string) => unknown;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      if (name === "EXT_color_buffer_float") return null;
      return getExtension.call(this, name);
    } as typeof WebGL2RenderingContext.prototype.getExtension;
  });
  await openLab(page);
  await page.setViewportSize({ width: 390, height: 700 });
  const frame = await page.evaluate(() => window.__world!.frame);
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(frame + 3);
  await loseContext(page);
  const stopped = await page.evaluate(() => window.__world!.frame);
  await page.evaluate(() => window.__contextControl!.restoreContext());
  await expect.poll(() => page.evaluate(() => window.__world!.frame)).toBeGreaterThan(stopped + 3);
  await expectRenderedScene(page);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("rgba8-portrait.png") });
  expect(errors).toEqual([]);
});

test("missing WebGL2 shows the static world", async ({ page }) => {
  const errors = await watchErrors(page);
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
      if (type === "webgl2") return null;
      return getContext.call(this, type, options);
    } as typeof getContext;
  });
  await page.goto("/world-lab");
  await expect(page.getByTestId("static-world")).toBeVisible();
  expect(errors).toEqual([]);
});
