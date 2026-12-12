import {expect, test} from "@playwright/test";
import type {BufferGeometry, ExtrudeGeometry, Mesh, MeshPhysicalMaterial, Points, ShaderMaterial, WebGLRenderer} from "three";
import {holdEngineDownload, skipMetalOpening, waitForMetalOpening} from "./world-entry";
import {RELEASE_TIMING} from "../../world/adventure/intro-timeline";

test.use({viewport: {width: 960, height: 600}, deviceScaleFactor: 2});

type CanvasState = {
  viewport: {width: number; height: number; dpr: number};
  host: {width: number; height: number};
  css: {width: number; height: number};
  drawingBuffer: {width: number; height: number};
  post: {width: number; height: number} | null;
  ratio: number | null;
  antiAliasing: string | null;
  writes: Array<{axis: "width" | "height"; value: number}>;
};

async function readCanvas(page: import("@playwright/test").Page): Promise<CanvasState> {
  return page.locator(".adventure-canvas canvas").evaluate(element => {
    const canvas = element as HTMLCanvasElement;
    const host = canvas.parentElement!;
    const cssRect = canvas.getBoundingClientRect();
    const writes = (window as unknown as {__canvasWritesFor?: (target: HTMLCanvasElement) => CanvasState["writes"]}).__canvasWritesFor?.(canvas) ?? [];
    const ratio = Number(canvas.dataset.ratio);
    const pipeline = JSON.parse(canvas.dataset.postprocess ?? "{}");
    return {
      viewport: {width: innerWidth, height: innerHeight, dpr: devicePixelRatio},
      host: {width: host.clientWidth, height: host.clientHeight},
      css: {width: Math.round(cssRect.width), height: Math.round(cssRect.height)},
      drawingBuffer: {width: canvas.width, height: canvas.height},
      post: Number.isFinite(pipeline.width) ? {width:pipeline.width,height:pipeline.height} : null,
      ratio: Number.isFinite(ratio) ? ratio : null,
      antiAliasing: canvas.dataset.antiAliasing ?? null,
      writes: writes.map(({axis, value}) => ({axis, value})),
    };
  });
}

function expectCanvasMatchesLayout(state: CanvasState) {
  expect(state.css).toEqual(state.host);
  expect(state.ratio).not.toBeNull();
  expect(state.post).toEqual(state.drawingBuffer);
  expect(state.drawingBuffer.width).toBe(Math.floor(state.host.width * state.ratio!));
  expect(state.drawingBuffer.height).toBe(Math.floor(state.host.height * state.ratio!));
}

async function setQuality(page: import("@playwright/test").Page, value: "high" | "smooth" | "low") {
  await page.getByRole("button", {name: "打开暂停菜单"}).click();
  await page.getByRole("radio", {name: {high:"高 High", smooth:"高（流畅）", low:"低 Low"}[value]}).check();
  const resume = page.getByRole("button", {name: "继续探索", exact: true});
  await expect(resume).toBeInViewport({ratio: 1});
  await resume.click();
  await expect(resume).toBeHidden();
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-quality", value, {timeout: 10_000});
}

test("keeps the renderer drawing buffer aligned across real resize and quality changes", async ({page}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const records = new WeakMap<HTMLCanvasElement, Array<{axis: "width" | "height"; value: number}>>();
    const install = (axis: "width" | "height") => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, axis);
      if (!descriptor?.get || !descriptor.set) throw new Error(`missing canvas ${axis} descriptor`);
      Object.defineProperty(HTMLCanvasElement.prototype, axis, {
        configurable: descriptor.configurable,
        enumerable: descriptor.enumerable,
        get: descriptor.get,
        set(value: number) {
          const list = records.get(this) ?? [];
          list.push({axis, value});
          records.set(this, list);
          descriptor.set!.call(this, value);
        },
      });
    };
    install("width"); install("height");
    (window as unknown as {__canvasWritesFor: (target: HTMLCanvasElement) => unknown}).__canvasWritesFor = target => records.get(target) ?? [];
    localStorage.setItem("zackshi.quality", "high");
  });

  await page.goto("/zh?debug=1&replay=1", {waitUntil: "domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adventure-root.is-explore .adv-hud__mission")).toBeVisible({timeout: 60_000});
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-quality", "high", {timeout: 10_000});

  const initial = await readCanvas(page);
  expect(initial.writes).toEqual([
    {axis:"width",value:1920},
    {axis:"height",value:1200},
  ]);
  expect(initial.viewport).toEqual({width: 960, height: 600, dpr: 2});
  expectCanvasMatchesLayout(initial);
  expect(initial.writes.length).toBeGreaterThan(0);
  // The first ResizeObserver notification must not rebuild an unchanged
  // drawing buffer after the engine's initial sizing pass.
  await page.waitForTimeout(500);
  const settled = await readCanvas(page);
  expect(settled.writes.length).toBe(initial.writes.length);

  // A large desktop resize exceeds the backing reuse budget.
  await page.setViewportSize({width: 880, height: 420});
  await expect.poll(async () => (await readCanvas(page)).host).toEqual({width: 880, height: 420});
  await expect.poll(async () => (await readCanvas(page)).post).toEqual({width:1760,height:840});
  const resized = await readCanvas(page);
  expectCanvasMatchesLayout(resized);
  expect(resized.writes.length - settled.writes.length).toBe(2);

  const beforeSameViewport = resized.writes.length;
  await page.setViewportSize({width: 880, height: 420});
  await page.waitForTimeout(500);
  const sameViewport = await readCanvas(page);
  expect(sameViewport.writes.length).toBe(beforeSameViewport);

  await setQuality(page, "low");
  const low = await readCanvas(page);
  expectCanvasMatchesLayout(low);
  expect(low.writes.length - sameViewport.writes.length).toBe(2);

  await setQuality(page, "high");
  const high = await readCanvas(page);
  expectCanvasMatchesLayout(high);
  expect(high.writes.length - low.writes.length).toBe(2);

  await page.setViewportSize({width: 960, height: 600});
  await expect.poll(async () => (await readCanvas(page)).host).toEqual({width: 960, height: 600});
  await expect.poll(async () => (await readCanvas(page)).post).toEqual({width:1920,height:1200});
  const restored = await readCanvas(page);
  expectCanvasMatchesLayout(restored);
  expect(restored.writes.length - high.writes.length).toBe(2);
});

test("the title selects graphics before WebGL even when the browser cannot save preferences", async ({page}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "zackshi.quality") throw new DOMException("Storage unavailable", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  const engine = await holdEngineDownload(page);
  await page.goto("/en?debug=1&replay=1", {waitUntil:"domcontentloaded"});
  try {
    await expect.poll(engine.intercepted, {timeout:15_000}).toBe(true);
    const quality = page.getByRole("combobox", {name:"Graphics quality"});
    await quality.selectOption("low");
    await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
    await skipMetalOpening(page);
  } finally {
    engine.release();
  }
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:60_000});
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-quality","low");
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("width","960");
});

function watchGraphicsErrors(page: import("@playwright/test").Page) {
  const graphicsErrors: string[] = [];
  page.on("console", message => {
    if (/GL_INVALID_|THREE\.WebGLProgram.*Error/i.test(message.text())) graphicsErrors.push(message.text());
  });
  page.on("pageerror", error => graphicsErrors.push(error.message));
  return graphicsErrors;
}

test("Smooth High keeps the native canvas through arrival and restores the selected render path on reload", async ({page}) => {
  test.setTimeout(120_000);
  const graphicsErrors = watchGraphicsErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem("zackshi.muted", "1");
    if (!localStorage.getItem("zackshi.quality")) localStorage.setItem("zackshi.quality", "smooth");
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(this: AudioNode, destination: AudioNode | AudioParam, ...args: unknown[]) {
      if (destination === this.context.destination) return destination;
      return Reflect.apply(connect, this, [destination, ...args]);
    } as typeof connect;
    HTMLMediaElement.prototype.play = function() { this.muted = true; return Promise.resolve(); };
  });
  await page.goto("/zh?debug=1&replay=1");
  await waitForMetalOpening(page);
  await expect.poll(async () => (await readCanvas(page)).post).toEqual({width:1920, height:1200});
  await page.keyboard.down("Space");
  try {
    await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase", "charged", {timeout:15_000});
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase", "transit");
  await expectScene("smooth", false);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:30_000});

  async function expectScene(mode: "high" | "smooth", inValley = true) {
    const canvas = page.locator(".adventure-canvas canvas");
    await expect(canvas).toHaveAttribute("data-quality", mode);
    await expect.poll(async () => canvas.evaluate(node => {
      const element = node as HTMLCanvasElement;
      const pipeline = JSON.parse(element.dataset.postprocess ?? "{}");
      const scale = element.dataset.quality === "smooth" && pipeline.temporal?.available ? 2 / 3 : 1;
      return [element.width, element.height, pipeline.width - Math.floor(element.width * scale),
        pipeline.height - Math.floor(element.height * scale)];
    }), {timeout:10_000}).toEqual([1920, 1200, 0, 0]);

    // A valid canvas size can hide a broken swap chain. In the valley the
    // previous raw frame must actually reach the resolve on supported GPUs.
    if (!inValley) return;
    const history = () => canvas.evaluate(node =>
      JSON.parse((node as HTMLCanvasElement).dataset.postprocess ?? "{}").temporal);
    const first = await history();
    if (first.available) {
      await expect.poll(async () => {
        const next = await history();
        return next.active ? next.resolvedFrames : 0;
      }, {timeout:15_000}).toBeGreaterThan(first.resolvedFrames);
    }
  }

  await expectScene("smooth");
  await page.setViewportSize({width:880,height:552});
  await expect.poll(async () => page.locator(".adventure-canvas canvas").evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const host = canvas.parentElement!;
    const pipeline = JSON.parse(canvas.dataset.postprocess ?? "{}");
    const ratio = pipeline.temporal?.active ? 4 / 3 : 2;
    return [host.clientWidth, host.clientHeight, canvas.width, canvas.height,
      pipeline.width - Math.floor(host.clientWidth * ratio), pipeline.height - Math.floor(host.clientHeight * ratio)];
  })).toEqual([880, 552, 1920, 1200, 0, 0]);
  await page.setViewportSize({width:960,height:600});
  await expectScene("smooth");
  await setQuality(page, "high");
  await expectScene("high");
  await setQuality(page, "smooth");
  await page.goto("/zh?debug=1");
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:60_000});
  await expectScene("smooth");
  expect(graphicsErrors).toEqual([]);
});

test("desktop Auto keeps its native canvas through flight and forest handoff", async ({page}) => {
  test.setTimeout(90_000);
  const graphicsErrors = watchGraphicsErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem("zackshi.muted", "1");
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(this: AudioNode, destination: AudioNode | AudioParam, ...args: unknown[]) {
      if (destination === this.context.destination) return destination;
      return Reflect.apply(connect, this, [destination, ...args]);
    } as typeof connect;
    HTMLMediaElement.prototype.play = function() { this.muted = true; return Promise.resolve(); };
  });

  await page.goto("/zh?debug=1&replay=1");
  await waitForMetalOpening(page);
  const rasterHistory = await page.locator(".adventure-canvas canvas").evaluateHandle(element => {
    const canvas = element as HTMLCanvasElement;
    const history = {canvasChanges: [] as string[], arrivalSizes: [] as string[]};
    new MutationObserver(records => {
      for (const {attributeName} of records) {
        if (attributeName === "width" || attributeName === "height") {
          history.canvasChanges.push(attributeName);
        }
      }
      if (canvas.dataset.mode === "prologue" && canvas.dataset.antiAliasing === "cubic-reconstruction") {
        const {width,height} = JSON.parse(canvas.dataset.postprocess ?? "{}");
        const size = `${width}x${height}`;
        if (!history.arrivalSizes.includes(size)) history.arrivalSizes.push(size);
      }
    }).observe(canvas, {attributes:true, attributeFilter:["width", "height", "data-postprocess"]});
    return history;
  });
  await page.keyboard.down("Space");
  try {
    await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase", "charged", {timeout:15_000});
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase", "transit");
  await expect.poll(() => readCanvas(page), {timeout:10_000}).toMatchObject({
    antiAliasing: "point-falloff",
    drawingBuffer: {width:1200, height:750},
    post: {width:1152, height:720},
    ratio: 1.25,
  });
  await expect.poll(() => readCanvas(page), {timeout:10_000}).toMatchObject({
    antiAliasing: "point-falloff",
    drawingBuffer: {width:1200, height:750},
    post: {width:960, height:600},
    ratio: 1.25,
  });

  // The forest uses a fixed 0.82x raster, then reconstructs onto the same
  // 1.25x display surface as the star flight and the first playable frames.
  const forest = {width: Math.floor(960 * .82), height: Math.floor(600 * .82)};
  await expect.poll(() => readCanvas(page), {timeout:15_000}).toMatchObject({
    antiAliasing: "cubic-reconstruction",
    drawingBuffer: {width:1200, height:750},
    post: forest,
    ratio: 1.25,
  });
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:30_000});
  await expect.poll(async () => {
    const {css, host, drawingBuffer, post, ratio, antiAliasing} = await readCanvas(page);
    return {
      antiAliasing, post, fitsHost: css.width === host.width && css.height === host.height,
      nativeOutput: drawingBuffer.width === Math.floor(host.width * (ratio ?? 0))
        && drawingBuffer.height === Math.floor(host.height * (ratio ?? 0)),
    };
  }).toEqual({
    antiAliasing: "cubic-reconstruction", post: {width:1080, height:675}, fitsHost:true, nativeOutput:true,
  });
  expect(await rasterHistory.jsonValue()).toEqual({canvasChanges: [], arrivalSizes: [`${forest.width}x${forest.height}`]});
  await rasterHistory.dispose();
  expect(graphicsErrors).toEqual([]);
});

test("replaying the metal opening uses the selected bevels, clearcoat and particle count", async ({page}, testInfo) => {
  test.setTimeout(120_000);
  type OpeningFrame = {bevels?:number; curves?:number; clearcoat:number; anisotropy:number;
    forgePoints:number; engineLight:boolean; optics?:boolean};
  type OpeningProbe = {frame?:OpeningFrame; releaseCount?:number; chipDraw?:number; starDraw?:number};
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(handoffStart => {
    localStorage.setItem("zackshi.muted", "1");
    localStorage.setItem("zackshi.quality", "high");
    const probe: OpeningProbe = {};
    Object.assign(window, {openingQualityProbe:probe});
    const devtools = new EventTarget();
    Object.defineProperty(window, "__THREE_DEVTOOLS__", {value:devtools});
    devtools.addEventListener("observe", event => {
      const renderer = (event as CustomEvent<WebGLRenderer & {isWebGLRenderer?: boolean}>).detail;
      if (!renderer?.isWebGLRenderer) return;
      const render = renderer.render;
      renderer.render = function(scene, camera) {
        const title = scene.getObjectByName("ForgedWordmark");
        const trail = scene.getObjectByName("ForgeTrail") as Points | undefined;
        if (title?.visible && trail && this.domElement.parentElement?.hasAttribute("data-intro-interactive")) {
          const letter = title.children[0] as Mesh<ExtrudeGeometry, MeshPhysicalMaterial>;
          const {bevelSegments, curveSegments} = letter.geometry.parameters.options;
          probe.frame = {bevels:bevelSegments, curves:curveSegments,
            clearcoat:letter.material.clearcoat, anisotropy:letter.material.anisotropy,
            forgePoints:trail.geometry.getAttribute("position").count,
            engineLight:Boolean(scene.getObjectByName("CourierEngineLight"))};
        }
        if (probe.frame && (scene as Mesh).isMesh && this.getRenderTarget()===null &&
          this.domElement.parentElement?.hasAttribute("data-intro-interactive")) {
          const {material} = scene as Mesh<BufferGeometry,ShaderMaterial>;
          probe.frame.optics=material.name==="MetalOpeningOptics";
        }
        const particles = scene.getObjectByName("ExpeditionParticleField") as Points<BufferGeometry, ShaderMaterial> | undefined;
        const count = particles?.material.uniforms.uMetalReleaseCount.value;
        if (particles && count) {
          probe.releaseCount = count;
          const drawCount = particles.geometry.drawRange.count;
          if (particles.material.uniforms.uMetalBlast.value.x <= handoffStart) probe.chipDraw ??= drawCount;
          else probe.starDraw ??= drawCount;
        }
        return render.call(this, scene, camera);
      };
    });
  }, RELEASE_TIMING.handoffStart);
  const readProbe = () => page.evaluate(() => (window as unknown as {openingQualityProbe:OpeningProbe}).openingQualityProbe);
  const frame = async () => {
    await waitForMetalOpening(page);
    return (await readProbe()).frame;
  };
  const mission = page.locator(".adventure-root.is-explore .adv-hud__mission");
  const replayWith = async (quality: "低 Low" | "高 High") => {
    await page.getByRole("button", {name:"打开暂停菜单"}).click();
    const pause = page.locator("dialog.adv-dialog--pause");
    await pause.getByRole("radio", {name:quality, exact:true}).check();
    await pause.getByRole("button", {name:"重播序章", exact:true}).click();
    return frame();
  };

  await page.goto("/zh?replay=1", {waitUntil:"domcontentloaded"});
  const high = await frame();
  await skipMetalOpening(page);
  await expect(mission).toBeVisible({timeout:35_000});
  const low = await replayWith("低 Low");
  await page.keyboard.down("Space");
  try {
    await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase","charged",{timeout:12_000});
  } finally { await page.keyboard.up("Space"); }
  await expect(mission).toBeVisible({timeout:40_000});
  const {releaseCount:lowRelease, chipDraw, starDraw} = await readProbe();
  const highAgain = await replayWith("高 High");
  await testInfo.attach("rendered-opening-quality", {
    body:JSON.stringify({high,low,lowRelease,chipDraw,starDraw,highAgain,errors}), contentType:"application/json",
  });
  expect(high).toEqual({bevels:5,curves:10,clearcoat:.23,anisotropy:.4,forgePoints:13638,engineLight:true,optics:true});
  expect(low).toEqual({bevels:2,curves:5,clearcoat:0,anisotropy:0,forgePoints:4432,engineLight:false,optics:false});
  expect(lowRelease).toBe(4000);
  expect(chipDraw).toBe(lowRelease);
  expect(starDraw).toBeGreaterThan(4000);
  expect(highAgain).toEqual(high);
  expect(errors).toEqual([]);
});
