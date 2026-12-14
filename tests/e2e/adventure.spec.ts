import {writeFile} from "node:fs/promises";
import {expect, test, type Page} from "@playwright/test";
import type {WebGLRenderer} from "three";
import {skipMetalOpening, waitForMetalOpening} from "./world-entry";

test.describe.configure({timeout: 120_000});

async function beginAdventure(page: Page, locale: "zh" | "en" = "zh") {
  await page.goto(`/${locale}?debug=1`, {waitUntil: "domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 30_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);
}

async function callAndMountStarwing(page: Page) {
  const summon = page.locator(".adv-summon");
  const panel = page.locator(".adv-air");
  await page.keyboard.press("f");
  await expect(summon).toContainText(/呼唤|Calling/);
  await expect(panel).toHaveAttribute("data-phase", /calling|perched/, {timeout: 30_000});
  await expect(summon).toContainText(/上鞍起飞|Mount and fly/, {timeout: 30_000});
  await page.keyboard.press("f");
  await expect(panel).toHaveAttribute("data-phase", /rising|flying/, {timeout: 15_000});
}

async function openMap(page: Page) {
  await page.locator(".adv-hud__tools").getByRole("button", {name: /地图|MAP/}).click();
  const map = page.locator("dialog.adv-dialog--map");
  await expect(map).toBeVisible();
  await expect(map.locator(".atlas-marker").first()).toBeEnabled({timeout: 30_000});
  return map;
}

async function travelToMarker(page: Page, markerIndex: number, destination: RegExp) {
  const map = await openMap(page);
  const marker = map.locator(".atlas-marker").nth(markerIndex);
  await expect(marker).toHaveAccessibleName(destination);
  const engravedName = marker.locator(".atlas-marker__caption b");
  await expect(engravedName).toBeVisible();
  await engravedName.click();
  await expect(map).toBeHidden({timeout: 10_000});
  const nearby = page.locator(".adv-nearby");
  await expect(nearby).toBeVisible({timeout: 45_000});
  // Wait for this destination to accept input before pressing E.
  await expect(nearby.locator("strong")).toHaveText(destination, {timeout: 45_000});
  await expect(nearby.locator("em")).toHaveText(/按 E|PRESS E/, {timeout: 45_000});
}

async function discoverProject(page: Page, markerIndex: number, destination: RegExp, href: RegExp, expectedProgress: number, storyClue?: string, storyCall?: string) {
  await travelToMarker(page, markerIndex, destination);
  await page.keyboard.press("e");
  const dialog = page.locator("dialog.adv-dialog--project");
  await expect(dialog).toBeVisible({timeout: 15_000});
  if (storyClue !== undefined && storyCall !== undefined) {
    await expect(dialog.locator(".adv-story-fragment__label")).toHaveText(storyClue);
    await expect(dialog.locator(".adv-story-fragment p")).toHaveText(storyCall);
  }
  await expect(dialog.getByRole("link", {name: /查看源码|View source/})).toHaveAttribute("href", href);
  await dialog.getByRole("button", {name: /关闭作品|Close project/}).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".adv-progress small")).toHaveText(new RegExp(`${expectedProgress} \/ 3`));
}

async function loseCurrentWebglContext(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector(".adventure-canvas canvas") as HTMLCanvasElement | null;
    const gl = canvas?.getContext("webgl2");
    const extension = gl?.getExtension("WEBGL_lose_context");
    if (!extension) throw new Error("WEBGL_lose_context is required for AdventureRoot recovery");
    extension.loseContext();
  });
}

async function retryFromTextEdition(page: Page, expectedProgress: number) {
  const fallback = page.locator(".adv-text-fallback");
  await fallback.getByRole("button", {name: /进入动态 3D 世界|ENTER THE ANIMATED 3D WORLD/}).click();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  await expect(page.locator(".adv-progress small")).toHaveText(new RegExp(`${expectedProgress} \/ 3`));
  await expect(page.locator(".adventure-canvas canvas")).toBeFocused();
}

async function assertWalksWithW(page: Page) {
  const world = page.locator(".adventure-canvas canvas");
  await expect(world).toHaveAttribute("data-position", /.+/);
  const readZ = async () => Number((await world.getAttribute("data-position"))?.split(",")[2]);
  const startZ = await readZ();
  await page.keyboard.down("w");
  try {
    await expect.poll(readZ).toBeLessThan(startZ - 1);
  } finally {
    await page.keyboard.up("w");
  }
}

async function walkUntil(page: Page, key: string, axis: number, target: number, increasing: boolean) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({axis, target, increasing}) => {
      const position = document.querySelector<HTMLCanvasElement>(".adventure-canvas canvas")?.dataset.position;
      if (!position) return false;
      const value = Number(position.split(",")[axis]);
      return increasing ? value >= target : value <= target;
    }, {axis, target, increasing}, {timeout: 20_000});
  } finally {
    await page.keyboard.up(key);
  }
}

test("looking up a project in the atlas and inspecting it at its station have distinct effects",async({page})=>{
  await beginAdventure(page);
  await page.keyboard.press("q");
  const radioReply = page.locator('.adv-storyline--signal[data-state="received"]');
  await expect(radioReply).toBeVisible({timeout:12_000});
  const reply = await radioReply.innerText();
  const original=page.url();
  const address=new URL(original);
  address.searchParams.set("project","virtualpad");
  const historyLength=await page.evaluate(()=>history.length);
  const atlas=await openMap(page);
  const atlasSlider=atlas.getByRole("slider");
  const assertPointerAlignment=async()=>{
    await expect.poll(async()=>atlas.locator(".field-atlas__svg").evaluate(svg=>{
      const pointer=svg.querySelector<SVGGElement>(".atlas-pointer");
      const selected=svg.parentElement?.querySelector<HTMLElement>(".atlas-marker.is-selected");
      const pointerMatrix=pointer?.getScreenCTM(), svgRect=svg.getBoundingClientRect(), markerRect=selected?.getBoundingClientRect();
      if(!pointerMatrix||!markerRect)return false;
      const center=new DOMPoint(50,50).matrixTransform(pointerMatrix);
      const tip=new DOMPoint(50,10).matrixTransform(pointerMatrix);
      const svgCenter={x:svgRect.left+svgRect.width/2,y:svgRect.top+svgRect.height/2};
      const markerCenter={x:markerRect.left+markerRect.width/2,y:markerRect.top+markerRect.height/2};
      // The needle extends past the marker to the rim. Compare the bearings.
      const bearing=(point:{x:number;y:number})=>Math.atan2(point.y-center.y,point.x-center.x);
      return Math.hypot(center.x-svgCenter.x,center.y-svgCenter.y)<1 &&
        Math.cos(bearing(tip)-bearing(markerCenter))>Math.cos(Math.PI/180);
    }),{timeout:1_000,intervals:[50,100,200]}).toBe(true);
  };
  await expect(atlasSlider).toHaveAttribute("aria-valuetext","双界控制台");
  await assertPointerAlignment();
  await expect(atlasSlider).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(atlasSlider).toHaveAttribute("aria-valuetext","记忆档案馆");
  await assertPointerAlignment();
  await expect(atlas.locator('article[aria-current=true]')).toContainText("Zhiji");
  const entry=atlas.locator(".adv-map-list article").filter({hasText:"VirtualPad"});
  const viewButton=entry.getByRole("button",{name:"查看作品"});
  await viewButton.click();
  await expect(page).toHaveURL(address.href);
  const archive=page.locator("dialog.adv-dialog--project");
  await expect(archive.getByRole("link",{name:"查看源码"})).toHaveAttribute("href",/VirtualPad$/);
  const author=archive.getByRole("button",{name:"联系 Zack"});
  await author.click();
  await expect(page.locator(".adv-dialog--about")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(author).toBeFocused();
  await expect(page).toHaveURL(address.href);
  await expect(archive.locator(".adv-inspection__stage")).toHaveCount(0);
  await expect(archive.locator(".adv-story-fragment")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(archive).toBeHidden();
  await expect(atlas).toBeVisible();
  await expect(atlasSlider).toHaveAttribute("aria-valuetext","记忆档案馆");
  await expect(viewButton).toBeFocused();
  await expect(page).toHaveURL(original);
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);
  await page.keyboard.press("Escape");
  await expect(atlas).toBeHidden();
  await expect(page.locator(".adv-hud")).toBeVisible();

  await travelToMarker(page,2,/双界控制台/);
  await page.keyboard.press("e");
  await expect(archive.locator(".adv-inspection__stage")).toBeVisible();
  await expect(archive.getByRole("heading",{name:"VirtualPad"})).toBeVisible();
  await expect(page).toHaveURL(address.href);
  await expect(archive.locator(".adv-story-fragment")).toBeVisible();
  await expect(page.locator(".adv-hud")).toBeHidden();
  const marker=page.locator(".adventure-canvas canvas");
  const position=await marker.getAttribute("data-position");
  await archive.getByRole("button",{name:"向右移动"}).click();
  await page.keyboard.press("ArrowRight");
  await expect(archive.locator(".adv-sample-track")).toHaveAccessibleName(/第 5 格/);
  await archive.getByRole("button",{name:"向右旋转"}).click();
  await page.keyboard.press("ArrowLeft");
  // Keep the next animation frame pending long enough to place focus as a
  // player who tabs to the call log immediately after closing the archive.
  const releaseFrames = await page.evaluateHandle(() => {
    const close = HTMLDialogElement.prototype.close;
    const schedule = window.requestAnimationFrame.bind(window);
    const delayed: FrameRequestCallback[] = [];
    HTMLDialogElement.prototype.close = function (...args) {
      close.apply(this, args);
      if (this.classList.contains("adv-dialog--project")) {
        window.requestAnimationFrame = callback => -delayed.push(callback);
      }
    };
    return async () => {
      HTMLDialogElement.prototype.close = close;
      window.requestAnimationFrame = schedule;
      if (!delayed.length) throw new Error("The close did not queue a focus restoration");
      for (const callback of delayed) schedule(callback);
      await new Promise(requestAnimationFrame);
    };
  });
  await page.keyboard.press("Escape");
  await expect(archive).toBeHidden();
  await expect(page.locator(".adv-hud")).toBeVisible();
  await expect(marker).toHaveAttribute("data-position",position!);
  await expect(page).toHaveURL(original);
  expect(await page.evaluate(()=>history.length)).toBe(historyLength);
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
  const callLogTrigger = page.getByRole("button", {name:"查看灯塔通联记录"});
  await callLogTrigger.focus();
  await releaseFrames.evaluate(release => release());
  await expect(callLogTrigger).toBeFocused({timeout:3000});
  await page.keyboard.press("Enter");
  await expect(page.locator(".adv-call-log[open] summary")).toBeFocused();
  await expect(atlas.getByRole("slider")).toHaveAttribute("aria-valuetext","记忆档案馆");
  await expect(atlas.locator('[data-record="reply"] dd')).toHaveText(reply);
  await page.keyboard.press("Escape");
  await expect(callLogTrigger).toBeFocused();
});

test("replay opening returns to the title ritual without losing an existing discovery", async ({page}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("opening-fixture-loaded")) return;
    sessionStorage.setItem("opening-fixture-loaded","1");
    localStorage.setItem("unknown-land:progress:v1", JSON.stringify({
      found: ["painbomber"],
      introSeen: true,
      finaleSeen: false,
    }));
  });

  await page.goto("/zh?replay=1&debug=1", {waitUntil: "domcontentloaded"});
  await waitForMetalOpening(page);
  await expect(page.locator(".adv-progress small")).toHaveCount(0);
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 30_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
  await assertWalksWithW(page);

  await page.goto("/zh", {waitUntil: "domcontentloaded"});
  const entry = page.locator(".adv-ritual");
  await expect(entry.getByRole("button", {name: "开始", exact: true})).toBeVisible();
  await expect(entry.getByRole("button", {name: "重播序章", exact: true})).toHaveCount(0);
  await expect(page.locator(".adv-hud__mission")).toHaveCount(0);
  await page.getByRole("button", {name: "继续探索翡翠星谷", exact: true}).click();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  await expect(page.locator(".adv-ritual")).toHaveCount(0);
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
});

test.afterEach(async ({page}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach("adventure-failure", {
      body: await page.screenshot({fullPage: false}),
      contentType: "image/png",
    });
  }
});

for (const locale of ["zh", "en"] as const) {
  test(`desktop mainline reaches all beacons, finale, and reload preservation (${locale})`, async ({page}) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", error => pageErrors.push(error));

    // A WebGL upload can fail without throwing or rejecting the streamed image.
    page.on("console", message => {
      if (/GL_INVALID_(?:VALUE|OPERATION).*texSubImage2D/i.test(message.text())) {
        pageErrors.push(new Error(message.text()));
      }
    });

    await beginAdventure(page, locale);
    const story = locale === "zh" ? {
      painbomber: {clue: "残呼 01 / 回声之环 · 声音", call: "我把声音留在石环里。等灯塔再听见这句话，它就知道是谁回来了。"},
      zhiji: {clue: "残呼 02 / 记忆档案馆 · 坐标", call: "灯塔熄灭前，我记下了它的位置。北岸的坐标就在这份档案里。"},
      virtualpad: {clue: "残呼 03 / 双界控制台 · 频率", call: "频率在控制台。把声音、坐标和频率带去北岸，把灯重新点亮。"},
    } : {
      painbomber: {clue: "FRAGMENT 01 / ECHO CHAMBER · VOICE", call: "I left my voice in the stone ring. When the beacon hears it again, it’ll know who’s come back."},
      zhiji: {clue: "FRAGMENT 02 / MEMORY ARCHIVE · COORDINATES", call: "I marked the beacon before it went dark. The coordinates for the north shore are in this archive."},
      virtualpad: {clue: "FRAGMENT 03 / DUALITY STATION · FREQUENCY", call: "The console holds the frequency. Take the voice, coordinates and frequency north to relight the beacon."},
    };

    await discoverProject(page, 0, /回声之环|THE ECHO CHAMBER/, /PainBomber/i, 1, story.painbomber.clue, story.painbomber.call);
    const logTrigger = page.getByRole("button", {name: /查看灯塔通联记录|Open beacon call log/});
    await logTrigger.focus();
    await page.keyboard.press("Enter");
    const callLog = page.locator(".adv-call-log[open]");
    await expect(callLog.locator("summary")).toBeFocused();
    await expect(callLog.locator('[data-record="arrival"] dd')).toContainText(
      locale === "zh" ? "到谷底，回我一声" : "Call back when you land",
    );
    await expect(callLog.locator('[data-record="painbomber"] dd')).toHaveText(story.painbomber.call);
    await expect(callLog.locator('[data-record="zhiji"]')).toHaveAttribute("data-recovered", "false");
    await expect(callLog.locator("blockquote")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(logTrigger).toBeFocused();
    await discoverProject(page, 1, /记忆档案馆|THE MEMORY ARCHIVE/, /zhiji-public/i, 2, story.zhiji.clue, story.zhiji.call);
    await discoverProject(page, 2, /双界控制台|THE DUALITY STATION/, /VirtualPad/i, 3, story.virtualpad.clue, story.virtualpad.call);

    await expect(page.locator(".adv-hud__mission strong"))
      .toContainText(locale === "zh" ? "三段记录已集齐" : "Three recordings recovered");

    const returnMap = await openMap(page);
    const dial = returnMap.getByRole("slider");
    const returnBeacon = locale === "zh" ? "归途灯塔" : "THE RETURN BEACON";
    await expect(dial).toHaveAttribute("aria-valuetext", returnBeacon);
    await dial.press("Enter");
    await expect(returnMap).toBeHidden();
    const nearbyBeacon = page.locator(".adv-nearby").filter({hasText:returnBeacon});
    await expect(nearbyBeacon.locator("em")).toHaveText(/按 E 唤醒归途|PRESS E TO AWAKEN/, {timeout: 45_000});
    await page.keyboard.press("e");
    const relay = page.locator(".adv-beacon-relay");
    await expect(relay.locator('[data-contact="painbomber"]')).toHaveAttribute("data-connected", "true");
    await expect(relay.locator('[data-contact="virtualpad"]')).toHaveAttribute("data-connected", "true");
    const transcript = relay.getByRole("list", {name: locale === "zh" ? "灯塔接入的记录" : "Beacon recordings"});
    await expect(transcript.locator("li strong")).toHaveText(["PainBomber", locale === "zh" ? "智记 Zhiji" : "Zhiji", "VirtualPad"]);
    await expect(transcript.locator("li p")).toHaveText([story.painbomber.call, story.zhiji.call, story.virtualpad.call]);
    await expect(transcript.locator("li p").last()).toBeVisible();
    const bounds = await relay.boundingBox();
    const viewport = page.viewportSize();
    expect(bounds && viewport && bounds.x >= 0 && bounds.y >= 0
      && bounds.x + bounds.width <= viewport.width
      && bounds.y + bounds.height <= viewport.height).toBe(true);
    await page.screenshot({path: test.info().outputPath("beacon-transcript.png")});
    const finale = page.locator(".adv-finale");
    await expect(finale).toBeVisible({timeout: 20_000});
    const finaleHeading=finale.getByRole("heading", {name: /世界的另一端|THE OTHER SIDE OF THE WORLD/});
    await expect(finaleHeading).toBeFocused();
    await page.keyboard.press("h");
    await expect(finale).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(finaleHeading).toBeFocused();
    const finaleDetails=finale.locator("details");
    await expect(finaleDetails).toHaveCount(1);
    await expect(finaleDetails).not.toHaveAttribute("open", "");
    await finaleDetails.locator("summary").click();
    await expect(finale.locator(".adv-finale__signal").first()).toBeVisible();
    await finaleDetails.locator("summary").click();
    await expect(finaleDetails).not.toHaveAttribute("open", "");
    const restoredCall = [story.painbomber.call, story.zhiji.call, story.virtualpad.call].join(locale === "zh" ? "" : " ");
    const connectedCall = locale === "zh" ? "Zack，我听见你了。线路已经接通。下次再进雨林，循着这盏灯回来。" : "Zack, I hear you. The line is open. Follow this light the next time you come through the rainforest.";
    await expect(finale.locator(".adv-finale__signal").nth(0)).toContainText(restoredCall);
    await expect(finale.locator(".adv-finale__signal").nth(1)).toHaveText(connectedCall);
    const signature = locale === "zh" ? "师贞祎 · AI Product Manager" : "Zack Shi · AI Product Manager";
    await expect(finale.locator("figcaption")).toContainText(signature);
    await expect(finale.getByRole("link", {name: /GitHub/i})).toBeVisible();
    await expect(finale).toHaveCSS("opacity", "1");
    const layout = await finale.evaluate(panel => {
      const rect = panel.getBoundingClientRect();
      return {left: rect.left, bottom: rect.bottom, right: rect.right,
        height: innerHeight, width: innerWidth, overflow: panel.scrollHeight - panel.clientHeight};
    });
    expect(layout.left).toBeGreaterThan(layout.width * .5);
    expect(layout.right).toBeLessThan(layout.width);
    expect(layout.bottom).toBeLessThan(layout.height);
    expect(layout.overflow).toBeLessThanOrEqual(1);
    const contactButton=finale.getByRole("button", {name: /联系 Zack Shi|CONTACT ZACK SHI/});
    await contactButton.click();
    const about=page.locator(".adv-dialog--about");
    await expect(about).toBeVisible();
    await expect(about.locator('a[href^="mailto:"]')).toBeVisible();
    await expect(about.locator('a[href="https://github.com/shizhen-yi"]')).toBeVisible();
    await expect(about.locator(".adv-qr img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(about).toBeHidden();
    await expect(finale).toBeVisible();
    await expect(contactButton).toBeFocused();
    const finalePath = test.info().outputPath("finale.png");
    await page.screenshot({path: finalePath});
    await test.info().attach("adventure-finale", {path: finalePath, contentType: "image/png"});

    await finale.getByRole("button", {name: /返回大陆|RETURN TO THE LAND/}).click();
    await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 15_000});
    await expect(page.locator(".adv-progress small")).toHaveText(/3 \/ 3/);
    await expect(nearbyBeacon.locator("em")).toHaveText(/按 E 重播终章|PRESS E TO REPLAY THE FINALE/);
    const read = page.getByRole("button",{name:/重读灯塔回信|READ THE BEACON LETTER/});
    await read.press("Enter");
    await expect(callLog.locator("summary")).toBeFocused();
    await expect(callLog.locator("blockquote")).toHaveText(connectedCall);
    await expect(callLog.locator("figcaption")).toContainText(signature);
    await page.keyboard.press("Escape");
    await expect(read).toBeFocused();

    await page.reload({waitUntil: "domcontentloaded"});
    await skipMetalOpening(page);
    await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
    await expect(page.locator(".adv-progress small")).toHaveText(/3 \/ 3/);
    const persistedMap = await openMap(page);
    const letter = persistedMap.getByRole("button",{name:/重读灯塔回信|READ THE BEACON LETTER/});
    await letter.click();
    await expect(callLog.locator("blockquote")).toHaveText(connectedCall);
    await expect(callLog.locator("blockquote")).toBeInViewport({ratio:1});
    await expect(callLog.locator("summary")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(letter).toBeVisible();
    const persistedProject = persistedMap.locator(".adv-map-list article").filter({hasText: /PainBomber|回声之环/});
    await persistedProject.getByRole("button", {name: /查看作品|VIEW WORK/}).click();
    const persistedDialog = page.locator("dialog.adv-dialog--project");
    await expect(persistedDialog.locator(".adv-story-fragment p")).toHaveText(story.painbomber.call);
    await persistedDialog.getByRole("button", {name: /关闭作品|Close project/}).click();
    await expect(persistedDialog).toBeHidden();
    expect(pageErrors, pageErrors.map(error => error.stack ?? error.message).join("\n")).toEqual([]);
  });
}

test("a narrow desktop can travel from the finale through About to a real exhibit", async ({page}) => {
  await page.setViewportSize({width:801, height:600});
  await page.addInitScript(() => localStorage.setItem("unknown-land:progress:v1", JSON.stringify({
    found:["painbomber","zhiji","virtualpad"], introSeen:true, finaleSeen:false
  })));
  await page.goto("/en?debug=1", {waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  const progress = page.locator(".adv-progress small");
  await expect(progress).toHaveText(/3 \/ 3/, {timeout:30_000});
  await travelToMarker(page, 3, /THE RETURN BEACON/);
  await page.keyboard.press("e");
  const finale = page.locator(".adv-finale");
  await expect(finale).toBeInViewport({ratio:1, timeout:20_000});
  await finale.locator("summary").click();
  const contact = finale.getByRole("button", {name:"CONTACT ZACK SHI"});
  await expect(contact).toBeInViewport({ratio:1});
  await contact.click();
  await page.locator(".adv-about-journey").click();
  await page.locator('.atlas-marker[data-place="virtualpad"]').click();
  const exhibit = page.locator(".adv-nearby").filter({hasText:"VirtualPad"});
  await expect(exhibit.locator("em")).toContainText("PRESS E", {timeout:30_000});
  await page.keyboard.press("e");
  await expect(page.locator(".adv-dialog--inspection")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(progress).toHaveText(/3 \/ 3/);
});

test("loading WebGL loss falls back to readable English and retries into movement", async ({page}) => {
  const asset = "**/models/adventure/explorer.glb";
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested = page.waitForRequest(asset);
  await page.route(asset, async route => {
    await gate;
    try {
      await route.continue();
    } catch (error) {
      // Chromium may already have cancelled the original request on disposal.
      if (!(error instanceof Error) || !error.message.includes("Route is already handled")) throw error;
    }
  }, {times: 1});
  try {
    await page.goto("/en?debug=1", {waitUntil: "domcontentloaded"});
    await skipMetalOpening(page);
    await requested;
    await loseCurrentWebglContext(page);
    const fallback = page.locator(".adv-text-fallback");
    await expect(fallback.getByRole("alert")).toContainText("Graphics interrupted");
    await expect(fallback.getByRole("heading", {name: "Emerald Star Valley", exact: true})).toBeVisible();
    await expect(fallback.getByRole("link", {name: /PainBomber/})).toBeVisible();
  } finally {
    release();
  }
  await retryFromTextEdition(page, 0);
  await assertWalksWithW(page);
});

test("discovered project remains readable after WebGL loss and retry preserves progress", async ({page}) => {
  await beginAdventure(page);
  await discoverProject(page, 0, /回声之环|THE ECHO CHAMBER/, /PainBomber/i, 1);
  await loseCurrentWebglContext(page);

  const fallback = page.locator(".adv-text-fallback");
  await expect(fallback).toBeVisible({timeout: 20_000});
  await expect(fallback.getByRole("heading", {name: "翡翠星谷", exact: true})).toHaveCount(1);
  await expect(fallback.locator(".adv-fallback-content .field-index").getByRole("link", {name: /PainBomber/})).toBeVisible();
  await retryFromTextEdition(page, 1);
  // The restored camera faces a solid ring half a metre ahead. Back away
  // from the exhibit before checking a full metre of forward movement.
  await expect(page.locator(".adv-nearby")).toContainText("PainBomber");
  const canvas=page.locator(".adventure-canvas canvas");
  await expect(canvas).toHaveAttribute("data-position", /^-/);
  const z=Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
  await walkUntil(page, "s", 2, z+1.7, true);
  await assertWalksWithW(page);
});

test("reduced motion gets the short opening and can still read the complete text edition", async ({page}) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  type PortraitFrame = {position: number[]; fov: number; reflection: number; tilt: number};
  await page.addInitScript(() => {
    localStorage.setItem("zackshi.muted", "1");
    const frames: {initial?: PortraitFrame; settled?: PortraitFrame; flightSamples: number; maxHorizonTilt: number} = {
      flightSamples: 0,
      maxHorizonTilt: 0,
    };
    Object.assign(window, {reducedPortraitFrames: frames});
    const devtools = new EventTarget();
    Object.defineProperty(window, "__THREE_DEVTOOLS__", {value: devtools});
    devtools.addEventListener("observe", event => {
      const renderer = (event as CustomEvent<WebGLRenderer & {isWebGLRenderer?: boolean}>).detail;
      if (!renderer?.isWebGLRenderer) return;
      const render = renderer.render;
      renderer.render = function (scene, camera) {
        const clock = Number(this.domElement.parentElement?.dataset.introTime);
        const word = scene.getObjectByName("ForgedWordmark");
        if (word && "fov" in camera && typeof camera.fov === "number" &&
            "environmentRotation" in scene && (clock >= .7 && !frames.initial || clock >= 5.1 && !frames.settled)) {
          const snapshot = {
            position: camera.position.toArray(), fov: camera.fov,
            reflection: (scene.environmentRotation as {y:number}).y, tilt: word.rotation.x,
          };
          if (!frames.initial) frames.initial = snapshot;
          if (clock >= 5.1) frames.settled = snapshot;
        }
        const result = render.call(this, scene, camera);
        const field = scene.getObjectByName("ExpeditionParticleField");
        if (field?.visible && "material" in field) {
          const {uniforms} = field.material as {uniforms?: {uMode?: {value: number}}};
          if (uniforms?.uMode?.value === 1) {
            frames.flightSamples++;
            frames.maxHorizonTilt = Math.max(frames.maxHorizonTilt, Math.abs(camera.matrixWorld.elements[1]));
          }
        }
        return result;
      };
    });
  });
  await page.goto("/zh", {waitUntil: "domcontentloaded"});
  const host = await waitForMetalOpening(page);
  expect(Number(await host.getAttribute("data-intro-time"))).toBeLessThan(1.4);
  expect(await host.evaluate(element => getComputedStyle(element, "::after").opacity)).toBe("0");
  const readFrames = () => page.evaluate(() => (window as unknown as {
    reducedPortraitFrames: {initial?: PortraitFrame; settled?: PortraitFrame; flightSamples: number; maxHorizonTilt: number};
  }).reducedPortraitFrames);
  await expect.poll(async () => (await readFrames()).settled, {timeout: 15_000}).toBeDefined();
  const {initial, settled} = await readFrames();
  expect(settled).toEqual(initial);
  expect(settled?.tilt).toBeCloseTo(-.065);

  await page.keyboard.down("Space");
  try {
    await expect(page.locator(".adv-gravity")).toHaveAttribute("data-phase", "charged", {timeout: 12_000});
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(page.locator(".adventure-root.is-explore .adv-hud__mission")).toBeVisible({timeout: 35_000});
  const {flightSamples, maxHorizonTilt} = await readFrames();
  expect(flightSamples).toBeGreaterThan(40);
  expect(maxHorizonTilt).toBeLessThan(.00001);

  await page.goto("/zh?text=1", {waitUntil: "domcontentloaded"});
  const fallback = page.locator(".adv-text-fallback");
  await expect(fallback).toHaveCount(1);
  await expect(fallback).toBeVisible({timeout: 10_000});
  await expect(fallback.getByRole("heading", {name: "翡翠星谷", exact: true})).toHaveCount(1);
  const works = fallback.locator(".adv-fallback-content .field-index");
  await expect(works.getByRole("link", {name: /PainBomber/})).toHaveAttribute("href", /PainBomber/);
  await expect(works.getByRole("link", {name: /VirtualPad/})).toHaveAttribute("href", /VirtualPad/);
  await expect(fallback.getByRole("link", {name: /zackshizhenyi@gmail.com/})).toBeVisible();
});

test("english explorer asset failure remains readable and retry restores W movement", async ({page}) => {
  const asset = "**/models/adventure/explorer.glb";
  await page.route(asset, route => route.abort());
  await page.goto("/en?debug=1", {waitUntil: "domcontentloaded"});
  await skipMetalOpening(page);

  const fallback = page.locator(".adv-text-fallback");
  await expect(fallback).toBeVisible({timeout: 30_000});
  await expect(fallback.getByRole("heading", {name: "Emerald Star Valley", exact: true})).toHaveCount(1);
  await expect(fallback.getByRole("alert")).toHaveText("The explorer could not be loaded");
  const works = fallback.locator(".adv-fallback-content .field-index");
  await expect(works.getByRole("link", {name: /PainBomber/})).toHaveAttribute("href", /PainBomber/);
  await expect(works.getByRole("link", {name: /VirtualPad/})).toHaveAttribute("href", /VirtualPad/);

  // The failed load is now fully represented by the readable fallback. Let
  // the normal retry remount request the real asset, without interception.
  await page.unroute(asset);
  await fallback.getByRole("button", {name: /ENTER THE ANIMATED 3D WORLD/}).click();
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout: 45_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);

  await assertWalksWithW(page);
});

for (const locale of ["zh", "en"] as const) {
  test(`the first sonar call links the trailhead reply to the same objective as the compass (${locale})`, async ({page}) => {
    await page.addInitScript(() => localStorage.setItem("zackshi.muted", "1"));
    await page.setViewportSize({width: 801, height: 600});
    await beginAdventure(page, locale);
    const en = locale === "en";
    const target = en ? "THE DUALITY STATION" : "双界控制台";
    const mission = page.locator(".adv-hud__mission strong");
    const compass = page.locator(".adv-compass__caption");
    const signal = page.locator(".adv-storyline--signal");
    await expect(mission).toContainText(target);
    await expect(compass).toContainText(target);
    await expect(signal).toHaveAttribute("data-state", "waiting");
    await expect(signal).toContainText(en ? "Press Q to send a signal" : "按 Q 发出信号");
    await page.keyboard.press("q");
    await expect(signal).toHaveAttribute("data-state", "received");
    await expect(page.locator(".adv-hud__mission .adv-kicker")).toHaveText(en ? "TRACKING THE CALL" : "正在追踪信号");
    await expect(signal).toContainText(en ? "The way home is in three recordings" : "回家的路线分存在三座信标");
    await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);
    const progress = page.locator(".adv-progress");
    expect(await progress.evaluate(row => {
      const count=row.querySelector("small")!;
      return count.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(count).lineHeight);
    })).toBe(true);
    await expect(compass.locator("b")).toHaveText("35 m");
    await compass.click();
    await expect(page.locator(".field-atlas__kicker")).toContainText("35 m");
    await page.keyboard.press("Escape");
    await expect(mission).toContainText(target);
  });
}

test("three sonar pulses receive a delayed fourth ring after resuming", async ({page}) => {
  await beginAdventure(page);
  const answer=page.getByText("你敲了三下。山谷回了第四下。",{exact:true});
  const readSonar=()=>page.locator(".adventure-canvas canvas").evaluate(canvas=>JSON.parse((canvas as HTMLElement).dataset.sonar ?? "{}"));
  for(let pulse=0;pulse<3;pulse++){
    const previous=(await readSonar()).sentAt;
    await page.keyboard.press("q");
    await expect.poll(async()=>(await readSonar()).sentAt).toBeGreaterThan(previous);
    if(pulse<2)await expect.poll(async()=>(await readSonar()).age,{intervals:[50]}).toBeGreaterThan(.85);
  }
  await expect(answer).toHaveCount(0);
  await page.keyboard.press("Escape");
  const pause=page.locator("dialog.adv-dialog--pause");
  await expect(pause).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(answer).toHaveCount(0);
  await pause.getByRole("button",{name:"继续探索",exact:true}).click();
  await expect(answer).toBeVisible();
  await expect.poll(async()=>(await readSonar()).echoOpacity,{intervals:[50]}).toBeGreaterThan(0);
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);
});

test("sonar discovers a landmark when the outward wave reaches it", async ({page}) => {
  await beginAdventure(page);
  const world = page.locator(".adventure-canvas canvas");
  const snapshot = () => world.evaluate(canvas => {
    const {position = "", sonar = "{}"} = (canvas as HTMLElement).dataset;
    const [x, , z] = position.split(",").map(Number);
    return {x, z, progress: document.querySelector(".adv-progress small")?.textContent, sonar: JSON.parse(sonar)};
  });
  await walkUntil(page, "w", 2, 12.6, false);
  await walkUntil(page, "d", 0, 9.7, true);
  // Let the 10 Hz position sample include the last frame before key-up.
  await page.waitForTimeout(200);
  const before = await snapshot();
  const distance = Math.hypot(24 - before.x, 15 - before.z);
  const arrival = distance / 17;
  expect(distance).toBeGreaterThan(13);
  expect(distance).toBeLessThan(16);
  expect(before.progress).toMatch(/0 \/ 3/);

  await page.keyboard.press("q");
  await expect.poll(async () => (await snapshot()).sonar.sentAt, {intervals: [25]}).toBeGreaterThan(before.sonar.sentAt);
  const during = await snapshot();
  expect(during.sonar.age).toBeLessThan(arrival - .18);
  expect(during.progress).toMatch(/0 \/ 3/);

  await expect.poll(async () => (await snapshot()).progress, {timeout: 4_000, intervals: [25]}).toMatch(/1 \/ 3/);
  const after = await snapshot();
  // Debug samples trail the HUD by up to one tenth of a game second.
  expect(after.sonar.age).toBeGreaterThanOrEqual(arrival - .12);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(.1);
  await test.info().attach("sonar-contact-states", {body: JSON.stringify({before, distance, arrival, during, after}, null, 2), contentType: "application/json"});

  const card = page.locator('.adv-field-transmission__card[data-record="virtualpad"]');
  const transcript = await card.locator("p").innerText();
  await expect(card).toHaveAttribute("data-destination", "zhiji");
  await walkUntil(page, "a", 0, 1.8, false);
  await expect(page.locator(".adv-compass__caption")).toContainText("回声之环");
  await expect(page.locator(".adv-hud__mission strong")).toContainText("回声之环");
  await expect(card).toHaveAttribute("data-destination", "painbomber");
  await expect(card.locator("small")).toContainText("回声之环");
  await expect(card.locator("p")).toHaveText(transcript);
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
});

test("a later sonar pulse leaves the first wave travelling from its original position", async ({page}) => {
  await beginAdventure(page);
  const world = page.locator(".adventure-canvas canvas");
  const snapshot = () => world.evaluate(canvas => {
    const {sonar = "{}"} = (canvas as HTMLCanvasElement).dataset;
    const state = JSON.parse(sonar) as {age:number; activePulses:{x:number;z:number;radius:number;opacity:number}[]};
    return {progress:document.querySelector(".adv-progress small")?.textContent,
      age:state.age, rings:state.activePulses.filter(pulse=>pulse.opacity>0)};
  });
  const distanceToConsole = (ring: {x:number;z:number}) => Math.hypot(24-ring.x,15-ring.z);
  const quick = {intervals:[20],timeout:5_000};
  await walkUntil(page,"w",2,12.6,false);
  await walkUntil(page,"d",0,7.9,true);
  await page.keyboard.press("q");
  await page.keyboard.down("a");
  let first: Awaited<ReturnType<typeof snapshot>>;
  try {
    // Record the outgoing wave before waiting for the next scan to unlock.
    await expect.poll(async () => (await snapshot()).rings.length,quick).toBe(1);
    first=await snapshot();
    await expect.poll(async () => (await snapshot()).age,quick).toBeGreaterThanOrEqual(.75);
  } finally {
    await page.keyboard.up("a");
  }
  expect(first.rings).toHaveLength(1);
  expect(distanceToConsole(first.rings[0])).toBeLessThan(17);
  expect(first.progress).toMatch(/0 \/ 3/);
  await page.keyboard.press("q");
  await expect.poll(async () => (await snapshot()).rings.length,quick).toBe(2);
  const overlap=await snapshot();
  const [older,newer]=overlap.rings;
  expect(older.x).toBeCloseTo(first.rings[0].x,3);
  expect(older.z).toBeCloseTo(first.rings[0].z,3);
  expect(older.radius-newer.radius).toBeGreaterThan(12);
  // The second emitter is outside the discovery radius. Only the first
  // wave can have reached this console when the player's journal updates.
  expect(distanceToConsole(newer)).toBeGreaterThan(17);
  await expect.poll(async () => (await snapshot()).progress,quick).toMatch(/1 \/ 3/);
  const contact=await snapshot();
  expect(contact.rings[1].radius).toBeLessThan(distanceToConsole(newer));
  await expect.poll(async () => (await snapshot()).rings.length,quick).toBe(1);
  const remaining=await snapshot();
  expect(remaining.rings[0].x).toBeCloseTo(newer.x,3);
  await expect.poll(async () => (await snapshot()).rings.length,quick).toBe(0);
  const trace=test.info().outputPath("two-waves.json");
  await writeFile(trace,JSON.stringify({first,overlap,contact,remaining},null,2));
  await test.info().attach("sonar-waves",{path:trace,contentType:"application/json"});
});

test("keyboard pause is available after entering the walkable world", async ({page}) => {
  await beginAdventure(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", {name: /暂停探索|PAUSED/})).toBeVisible();
  await expect(page.getByRole("button", {name: /继续探索|RESUME EXPEDITION/})).toBeVisible();
  const help=page.locator(".adv-dialog--pause .adv-help");
  await expect(help).toContainText("W A S D");
  await expect(help).toContainText("42 秒");
});

async function inspectPerchedStarwing(page:Page) {
  const canvas=page.locator(".adventure-canvas canvas");
  await canvas.hover({position:{x:100,y:150}});
  await page.mouse.wheel(0,-980);
  await expect.poll(async()=>Number(await canvas.getAttribute("data-camera-fov")??60)).toBeLessThan(25);
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase","perched");
}

test("Starwing summon can be cancelled before mounting and the next flight opens its course in the atlas", async ({page}) => {
  await beginAdventure(page,"en");
  const summon=page.locator(".adv-summon");
  const panel=page.locator(".adv-air");
  const canvas=page.locator(".adventure-canvas canvas");
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/starwing.glb",async route=>{await pending;await route.continue();},{times:1});
  const loaded=page.waitForEvent("requestfinished",req=>req.url().endsWith("/starwing.glb"));
  await page.keyboard.press("f");
  await expect(summon).toContainText("Calling");
  await page.keyboard.press("f");
  await expect(summon).toContainText(/呼唤星翎|Call Starwing/);
  release();
  await loaded;
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(panel).toHaveAttribute("data-phase", /calling|perched/, {timeout: 30_000});
  await expect(summon).toContainText("Mount and fly", {timeout: 30_000});
  await inspectPerchedStarwing(page);
  await page.keyboard.press("f");
  await expect(canvas).toHaveAccessibleDescription(/Scroll Zoom/);
  await expect(canvas).not.toHaveAccessibleDescription(/Q scan/i);
  const course=panel.locator(".adv-compass");
  await expect(course).toContainText("THE DUALITY STATION",{timeout:25_000});
  await course.click();
  await expect(page.locator(".adv-dialog--map [role=slider]")).toHaveAttribute("aria-valuetext","THE DUALITY STATION");
  await expect(canvas).toHaveAttribute("data-paused","true");
  await page.keyboard.press("Escape");
  await expect(course).toBeFocused();
  await expect(canvas).toHaveAttribute("data-paused","false");
  await expect(panel).toHaveAttribute("data-phase","flying",{timeout:15_000});
  await expect.poll(async()=>Number(await canvas.getAttribute("data-camera-fov"))).toBeGreaterThan(58);
  const distance=async()=>Number(await canvas.getAttribute('data-camera-distance'));
  await expect.poll(distance).toBeGreaterThan(9);
  await canvas.hover({position:{x:100,y:150}});
  await page.mouse.wheel(0,-900);
  await expect.poll(distance).toBeLessThan(4.5);
  await expect(canvas).toHaveAttribute('data-avatar-visibility','1.000');
  await page.mouse.wheel(0,900);
  await expect.poll(distance).toBeGreaterThan(9);
});

test("Starwing loads on request, pauses in flight, and lands without discovering a station", async ({page}) => {
  const requests:string[]=[];
  page.on('request',request=>{if(request.url().endsWith('/starwing.glb'))requests.push(request.url());});
  await beginAdventure(page);
  const canvas=page.locator('.adventure-canvas canvas');
  await expect(canvas).toHaveAttribute('data-position', /,/);
  const origin=await canvas.getAttribute('data-position');
  expect(requests).toHaveLength(0);
  await callAndMountStarwing(page);
  const panel=page.locator('.adv-air');
  await expect(panel).toHaveAttribute('data-phase','flying',{timeout:15_000});
  await expect(panel.locator('.adv-compass')).toContainText('双界控制台');
  await page.keyboard.down('d');
  await expect.poll(async()=>Math.abs(Number((await canvas.getAttribute('data-position'))?.split(',')[0]))).toBeGreaterThan(.3);
  await page.keyboard.up('d');
  await page.keyboard.press('Escape');
  await expect(canvas).toHaveAttribute('data-paused','true');
  const paused=await canvas.getAttribute('data-position');
  const help=page.locator(".adv-dialog--pause .adv-help");
  const seconds=(await panel.locator("small").textContent())!.match(/\d+ s/)![0];
  await expect(help).toContainText(seconds);
  await expect(help).toContainText("返回起点");
  await expect(help).not.toContainText("W A S D");
  await page.keyboard.press('f');
  await expect(panel).toHaveAttribute('data-phase','flying');
  expect(await canvas.getAttribute('data-position')).toBe(paused);
  await page.keyboard.press('Escape');
  await expect(canvas).toHaveAttribute('data-paused','false');
  await page.keyboard.press('q');
  await page.keyboard.press('e');
  await page.locator('.adv-summon').click();
  await expect(panel).toHaveCount(0,{timeout:20_000});
  await expect(canvas).toHaveAttribute('data-position',origin!);
  await expect(page.locator('.adv-progress small')).toHaveText(/0 \/ 3/);
  await page.keyboard.press('f');
  await expect(panel).toBeVisible();
  await travelToMarker(page,2,/双界控制台/);
  await expect(panel).toHaveCount(0);
  expect(requests).toHaveLength(1);
});

test("the airborne atlas redirects Starwing in place and only discovers the chosen exhibit at touchdown", async ({page}) => {
  await beginAdventure(page);
  await callAndMountStarwing(page);
  const air=page.locator(".adv-air");
  const canvas=page.locator(".adventure-canvas canvas");
  const position=async()=>(await canvas.getAttribute("data-position"))!.split(",").map(Number);
  await expect.poll(async()=>(await position())[2],{timeout:25_000}).toBeLessThan(4);
  const atlas=await openMap(page);
  await expect(atlas.locator(".field-atlas__travel")).toHaveText("飞往");
  await atlas.locator(".atlas-marker[data-place=painbomber]").click();
  await expect(air).toHaveAttribute("data-guided");
  expect((await position())[1]).toBeGreaterThan(25);
  await expect(air).toContainText("回声之环");
  await openMap(page);
  await atlas.getByRole("button",{name:"飞往记忆档案馆",exact:true}).click();
  await expect(air).toContainText("记忆档案馆");
  await expect(air).toHaveAttribute("data-phase","landing",{timeout:25_000});
  const found=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("unknown-land:progress:v1")||"{}").found??[]);
  expect(await found()).toEqual([]);
  await expect(page.locator(".adv-nearby strong")).toContainText("智记",{timeout:15_000});
  expect(await found()).toEqual(["zhiji"]);
  await page.keyboard.press("e");
  await expect(page.locator(".adv-inspection__stage")).toBeVisible();
});

test("Starwing can land at a project and open its exhibit on a second interaction", async ({page}) => {
  await beginAdventure(page);
  const canvas=page.locator(".adventure-canvas canvas");
  const panel=page.locator(".adv-air");
  await callAndMountStarwing(page);
  await expect(panel).toHaveAttribute("data-phase","flying",{timeout:15_000});
  await page.keyboard.down("d");
  await expect.poll(async()=>Number((await canvas.getAttribute("data-position"))?.split(",")[0]),
    {intervals:[60]}).toBeGreaterThan(4.3);
  await page.keyboard.up("d");
  const land=page.getByRole("button",{name:/双界控制台.*降落/});
  await expect(land).toBeVisible({timeout:10_000});
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-dialog--pause .adv-help")).toContainText("降落在双界控制台");
  await page.keyboard.press("Escape");
  await page.keyboard.press("e");
  await expect(panel).toHaveAttribute("data-phase","landing");
  await expect(land).toHaveCount(0);
  await expect(panel).toHaveCount(0,{timeout:15_000});
  const [x,,z]=(await canvas.getAttribute("data-position"))!.split(",").map(Number);
  expect(Math.hypot(x-24,z-15)).toBeCloseTo(6.5,2);
  expect(x).toBeLessThan(24);
  expect(z).toBeLessThan(15);
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
  const exhibit=page.locator(".adv-dialog--project .adv-inspection__stage");
  await expect(exhibit).toHaveCount(0);
  await page.keyboard.press("e");
  await expect(exhibit).toBeVisible();
  await expect(page.getByRole("heading",{name:"VirtualPad"})).toBeVisible();
});

test("Starwing waiting summon cancels when the explorer walks away", async ({page}) => {
  await beginAdventure(page);
  const summon=page.locator(".adv-summon");
  const panel=page.locator(".adv-air");
  await page.keyboard.press("f");
  await expect(panel).toHaveAttribute("data-phase",/calling|perched/,{timeout:30_000});
  await expect(summon).toContainText("上鞍起飞");
  await expect(panel.locator(":scope > span")).toHaveCount(0);
  const canvas=page.locator(".adventure-canvas canvas");
  await inspectPerchedStarwing(page);
  const start=Number((await canvas.getAttribute("data-position"))!.split(",")[2]);
  await page.keyboard.down("w");
  try { await expect.poll(async()=>Number((await canvas.getAttribute("data-position"))!.split(",")[2])).toBeLessThan(start-1); }
  finally { await page.keyboard.up("w"); }
  await expect(panel).toHaveCount(0,{timeout:5_000});
  await expect.poll(async()=>Number(await canvas.getAttribute("data-camera-fov"))).toBeGreaterThan(58);
  await expect(summon).toContainText(/呼唤星翎|Call Starwing/);
});

test("flying past the lookout clears the arrival prompt together with the landing action", async ({page}) => {
  await page.setViewportSize({width:801,height:600});
  await beginAdventure(page, "en");
  await callAndMountStarwing(page);
  const panel=page.locator(".adv-air");
  const land=page.getByRole("button",{name:/Twin Falls Lookout.*LAND/});
  await page.keyboard.down("w");
  await page.keyboard.down("Shift");
  try {
    await expect(land).toBeVisible({timeout:55_000});
    await expect(panel).toContainText("Arrived");
    const home = await page.locator(".adv-summon").boundingBox();
    const landing = await land.boundingBox();
    expect(home && landing && home.x + home.width < landing.x).toBe(true);
    await expect(land).toBeHidden({timeout:20_000});
    expect(await panel.innerText()).not.toContain("Arrived");
    await page.keyboard.press("e");
    await expect(panel).toContainText("Rim ahead",{timeout:7_000});
    await expect(panel).toHaveAttribute("data-phase","flying");
    await expect(panel).toHaveAttribute("data-phase","turning",{timeout:7_000});
    await expect(panel.locator("small")).toHaveText(/Turning back.*\d+ s/);
    await expect(panel.getByRole("button",{name:/Back to Twin Falls/})).toBeVisible();
    await page.keyboard.press("q");
    // An OS repeat of the W held before Q must not cancel the new course.
    await page.keyboard.down("w");
    await expect(panel).toHaveAttribute("data-guided");
    await expect(land).toBeVisible({timeout:15_000});
    await page.keyboard.press("e");
    await expect(page.locator("[data-lookout]")).toBeVisible({timeout:20_000});
    await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-found","");
  } finally {
    await page.keyboard.up("Shift");
    await page.keyboard.up("w");
  }
});

test("Starwing W plus Shift crosses the falls, lands on the lookout and returns home", async ({page}) => {
  const requests: string[] = [];
  page.on("request", r => { if (r.url().includes("/twin-falls.")) requests.push(r.url()); });
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    const probe = {starts:0, ended:0};
    Object.assign(window, {summitProbe:probe});
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.loop && Math.abs((this.buffer?.duration ?? 0) - 64) < .1) {
        probe.starts++;
        this.addEventListener("ended", () => probe.ended++);
      }
      return start.apply(this,args);
    };
  });
  const music = () => page.evaluate(() => (window as unknown as {summitProbe:{starts:number;ended:number}}).summitProbe);
  await beginAdventure(page);
  expect(requests).toHaveLength(0);
  await callAndMountStarwing(page);
  const canvas=page.locator(".adventure-canvas canvas");
  const origin=(await canvas.getAttribute("data-position"))!.split(",").map(Number);
  const readPosition=async()=>((await canvas.getAttribute("data-position"))!.split(",").map(Number));
  await page.keyboard.down("w");
  await page.keyboard.down("Shift");
  try { await expect.poll(async()=>(await readPosition())[2],{timeout:55_000,intervals:[100,200,500]}).toBeLessThan(-125); }
  finally { await page.keyboard.up("Shift"); await page.keyboard.up("w"); }
  await expect(page.locator(".adv-air")).toContainText("已抵达");
  await page.getByRole("button",{name:/双瀑观景台.*降落/}).click();
  await expect(page.locator("[data-lookout]")).toBeVisible({timeout:20_000});
  await expect.poll(music).toEqual({starts:1,ended:0});
  const help=page.locator(".adv-dialog--pause .adv-help");
  await page.keyboard.press("Escape");
  await expect(help).toContainText("返回谷底");
  await expect(help.getByText("E",{exact:true})).toHaveCount(0);
  await page.keyboard.press("Escape");
  const [x,height,center]=await readPosition();
  expect(height).toBeCloseTo(72);
  const map=await openMap(page);
  await expect(map.locator(".field-atlas__kicker")).toContainText("图外航线");
  await expect(map.getByRole("slider")).toHaveAttribute("aria-valuetext","记忆档案馆");
  // The line from the rim must keep the real approach from the lookout.
  const bearing=await map.locator(".atlas-player").evaluate(player=>{
    const toChart=(player as SVGGElement).transform.baseVal.getItem(0).matrix;
    const marker=player.closest(".field-atlas")!.querySelector<HTMLElement>(".atlas-marker.is-selected")!;
    return Math.atan2(parseFloat(marker.style.top)-toChart.f,parseFloat(marker.style.left)-toChart.e);
  });
  expect(bearing).toBeCloseTo(Math.atan2(-24-center,22-x),3);
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-hud__tools").getByRole("button",{name:/地图/})).toBeFocused();
  await page.keyboard.down("w");
  try { await expect.poll(async()=>(await readPosition())[2]).toBeGreaterThan(center+3); }
  finally { await page.keyboard.up("w"); }
  await expect(canvas).toBeFocused();
  await page.keyboard.press("Space");
  await expect.poll(async()=>(await readPosition())[1],{intervals:[40]}).toBeGreaterThan(height+.3);
  await expect.poll(async()=>(await readPosition())[1]).toBeCloseTo(height);
  expect((await readPosition())[2]).toBeLessThan(center+4);
  await page.keyboard.press("f");
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase","perched");
  const hint=page.locator(".adv-air small");
  await expect(hint).toContainText("向南");
  await page.keyboard.press("Escape");
  await expect(help).toContainText((await hint.textContent())!);
  await page.keyboard.press("Escape");
  await page.keyboard.press("f");
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase","flying",{timeout:20_000});
  await expect(page.locator(".adv-summon")).toContainText("返回谷底");
  await page.keyboard.press("f");
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase","returning",{timeout:8_000});
  await expect.poll(async()=>{const [x,,z]=await readPosition();return Math.hypot(x-origin[0],z-origin[2]);},{timeout:30_000}).toBeLessThan(.75);
  await expect(page.locator(".adv-air")).toHaveCount(0,{timeout:15_000});
  await expect.poll(music,{timeout:10_000}).toEqual({starts:1,ended:1});
  expect(requests).toHaveLength(1);
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/);
});

test("Starwing guides the rider from a different heading to Twin Falls and on to an undiscovered project", async ({page}) => {
  await beginAdventure(page);
  await travelToMarker(page,2,/双界控制台/);
  await page.keyboard.press("f");
  const panel=page.locator(".adv-air");
  await expect(panel).toHaveAttribute("data-phase","perched",{timeout:30_000});
  await expect(page.locator(".adv-guided")).toBeVisible();
  await page.keyboard.press("q");
  await expect(panel).toHaveAttribute("data-guided");
  await expect(panel).toHaveAttribute("data-phase","flying",{timeout:20_000});
  const lookout=page.locator(".adv-nearby");
  await expect(lookout).toBeVisible({timeout:55_000});
  await expect(lookout).toContainText("双瀑观景台");
  await page.keyboard.press("e");
  await expect(page.locator("[data-lookout]")).toBeVisible({timeout:20_000});
  // Looking north changes free flight, but Q must still follow the gold needle.
  await page.mouse.move(150,340);
  await page.mouse.down();
  await page.mouse.move(935,340,{steps:12});
  await page.mouse.up();
  await expect(page.locator("[data-lookout]")).toContainText("飞向浮岛");
  const canvas=page.locator(".adventure-canvas canvas");
  const position=await canvas.getAttribute("data-position");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"继续探索翡翠星谷"}).click();
  await expect(page.locator("[data-lookout]")).toContainText("飞向浮岛",{timeout:45_000});
  await expect(canvas).toHaveAttribute("data-position",position!);
  expect(await page.evaluate(()=>performance.getEntriesByType("resource").some(r=>r.name.endsWith("/starwing.glb")))).toBe(false);
  await page.keyboard.press("f");
  await expect(panel).toHaveAttribute("data-phase","perched",{timeout:30_000});
  await expect(page.locator(".adv-guided")).toContainText("智记");
  await expect(panel).toContainText("向北");
  await page.keyboard.press("q");
  await expect(panel).toHaveAttribute("data-guided");
  await expect(panel).toContainText("记忆档案馆");
  await expect(panel).toHaveAttribute("data-phase","landing",{timeout:45_000});
  await expect(page.locator(".adv-nearby strong")).toContainText("智记",{timeout:20_000});
  await page.keyboard.press("e");
  await expect(page.locator(".adv-inspection__stage")).toBeVisible();
});

test("desktop shortcuts leave the explorer still and modified releases end a stride", async ({page}) => {
  await beginAdventure(page);
  const canvas = page.locator(".adventure-canvas canvas");
  const held = () => canvas.evaluate(c => JSON.parse((c as HTMLElement).dataset.input || "{}").keys);
  await expect.poll(held).toEqual([]);
  const start = await canvas.getAttribute("data-position");
  // Dispatch the DOM events without asking the browser to bookmark or navigate.
  const accepted = await canvas.evaluate(c => [
    {code:"KeyD",metaKey:true}, {code:"KeyS",ctrlKey:true}, {code:"ArrowLeft",altKey:true},
    {code:"Space",isComposing:true}
  ].map(init => c.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,cancelable:true,...init}))));
  expect(accepted).toEqual([true,true,true,true]);
  await page.keyboard.down("w");
  try {
    await expect.poll(held).toEqual(["KeyW"]);
    await expect(canvas).not.toHaveAttribute("data-position",start!);
    await page.keyboard.down("Control");
    await page.keyboard.up("w");
    await expect.poll(held).toEqual([]);
  } finally {
    await page.keyboard.up("Control");
    await page.keyboard.up("w");
  }
});

test("a single steering tap takes over Starwing's guided flight after a pause", async ({page}) => {
  await page.setViewportSize({width:801,height:600});
  await beginAdventure(page,"en");
  await page.keyboard.press("f");
  await page.getByRole("button",{name:/Fly to Twin Falls/}).click();
  const air=page.locator(".adv-air");
  await expect(air).toHaveAttribute("data-phase","flying",{timeout:20_000});
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-help")).toContainText("Take control");
  await page.keyboard.press("ArrowRight");
  await expect(air).toHaveAttribute("data-guided");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+ArrowRight");
  await expect(air).toHaveAttribute("data-guided");
  await page.keyboard.press("ArrowRight");
  await expect(air).not.toHaveAttribute("data-guided");
  await expect(air.locator(".adv-compass")).toContainText("THE DUALITY STATION");
  await page.keyboard.press("f");
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/,{timeout:20_000});
});

test("the title offers work and contact before play, and H clears the scene without pausing it", async ({page})=>{
  await page.goto("/zh?debug=1",{waitUntil:"domcontentloaded"});
  await expect(page.locator("#adv-ritual-heading")).toContainText("ZACK SHI");
  const gate = page.locator(".adv-ritual[data-enter-gate][data-hydrated]");
  await gate.getByRole("button",{name:"关于与联系"}).press("Enter");
  await expect(page.locator(".adv-dialog--about a[href^='mailto:']")).toBeVisible();
  await page.keyboard.press("Escape");
  await gate.getByRole("button",{name:"查看作品"}).press("Enter");
  await expect(page.locator(".adv-dialog--map")).toBeHidden();
  const work = page.locator(".adv-dialog--project");
  await expect(work.getByRole("heading", {name:"PainBomber"})).toBeVisible();
  await work.getByRole("button", {name:"开始 3 秒倒计时"}).click();
  await work.getByRole("button", {name:"我去干活了"}).click();
  await expect(work.getByRole("button", {name:"开始 3 秒倒计时"})).toBeVisible();
  await expect(page.locator(".adv-dialog--project").getByRole("link",{name:"查看源码"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gate.getByRole("button",{name:"查看作品"})).toBeFocused();
  await skipMetalOpening(page);
  await expect(page.locator(".adv-summon")).toBeVisible({timeout:45_000});
  // The former title preview cannot interrupt exploration via Forward.
  await page.goForward();
  await expect(page).toHaveURL("/zh?debug=1");
  await expect(work).toBeHidden();
  await page.keyboard.press("h");
  await expect(page.locator(".adv-hud")).toBeHidden();
  await expect(page.locator(".adv-summon")).toBeHidden();
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-paused","false");
  await page.keyboard.press("h");
  await expect(page.locator(".adv-hud")).toBeVisible();
});

test("a paused rider can try a project, contact Zack and cancel a reset without losing time", async ({page})=>{
  await beginAdventure(page);
  await callAndMountStarwing(page);
  const canvas=page.locator(".adventure-canvas canvas");
  const pause=page.locator(".adv-dialog--pause");
  const about=page.locator(".adv-dialog--about");
  const map=page.locator(".adv-dialog--map");
  const project=page.locator(".adv-dialog--project");
  const esc=()=>page.keyboard.press("Escape");
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase","flying");
  await esc();
  await expect(canvas).toHaveAttribute("data-paused","true");
  const position=await canvas.getAttribute("data-position");
  const clock=pause.locator(".adv-help__heading span");
  const reading=await clock.innerText();
  const profile=pause.getByRole("button",{name:"关于与联系"});
  await profile.click();
  await expect(about).toBeVisible();
  await esc();
  await expect(profile).toBeFocused();
  const restart=pause.getByRole("button",{name:"重新开始",exact:true});
  await restart.click();
  await expect(pause.getByRole("button",{name:"取消",exact:true})).toBeFocused();
  await esc();
  await expect(restart).toBeFocused();
  await page.keyboard.press("m");
  const work=map.locator(".adv-map-list__view").nth(1);
  await work.click();
  await project.locator(".adv-split").click();
  const slot=project.locator(".adv-schedule button").last();
  await slot.click();
  const contact=project.getByRole("button",{name:"联系 Zack"});
  await contact.click();
  await about.locator(".adv-about-journey").click();
  await expect(contact).toBeFocused();
  await expect(slot).toHaveAttribute("aria-pressed","true");
  await esc();
  await expect(work).toBeFocused();
  await esc();
  await expect(pause.getByRole("button",{name:"地图领航"})).toBeFocused();
  await expect(clock).toHaveText(reading);
  await expect(canvas).toHaveAttribute("data-paused","true");
  expect(await canvas.getAttribute("data-position")).toBe(position);
  await page.keyboard.press("Enter");
  await map.locator(".adv-map-list__travel").nth(1).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator(".adv-air")).toHaveAttribute("data-guided","true");
  await expect(canvas).toHaveAttribute("data-paused","false");
});

test("resizing during pause keeps a painted scene without resuming exploration", async ({page})=>{
  await beginAdventure(page,"en");
  await page.keyboard.press("Escape");
  const canvas=page.locator(".adventure-canvas canvas");
  await expect(canvas).toHaveAttribute("data-paused","true");
  const position=await canvas.getAttribute("data-position");
  await page.setViewportSize({width:960,height:600});
  await expect(page.locator(".adv-dialog--pause .adv-pause-switches")).toBeInViewport({ratio:1});
  // Read the displayed frame between the menus. WebGL may have already
  // discarded the contents of its drawing buffer at screenshot time.
  const frame=await page.screenshot({clip:{x:390,y:150,width:140,height:300}});
  const contrast=await page.evaluate(async png=>{
    const image=new Image();
    image.src="data:image/png;base64,"+png;
    await image.decode();
    const ctx=document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(image,0,0,32,64);
    const colors=ctx.getImageData(0,0,32,64).data.filter((_,i)=>i%4===1);
    return Math.max(...colors)-Math.min(...colors);
  },frame.toString("base64"));
  expect(contrast).toBeGreaterThan(40);
  await expect(canvas).toHaveAttribute("data-paused","true");
  expect(await canvas.getAttribute("data-position")).toBe(position);
});

test("the atlas names the actual crossing, lets the reader change course and restores walking on arrival",async({page})=>{
  await beginAdventure(page,"en");
  const map=await openMap(page);
  const crossing=page.locator(".adv-passage");
  const canvas=page.locator(".adventure-canvas canvas");
  await map.locator(".adv-map-list__travel").first().click();
  await expect(crossing).toContainText("THE ECHO CHAMBER");
  await expect(page.locator(".adv-compass,.adv-summon,.adv-controls,.adv-secret")).toHaveCount(0);
  await page.keyboard.press("h");
  await expect(crossing).toBeHidden();
  await page.keyboard.press("h");
  await expect(crossing).toBeVisible();
  await page.keyboard.press("m");
  await expect(map.getByRole("slider")).toHaveAttribute("aria-valuetext","THE ECHO CHAMBER");
  await expect(canvas).toHaveAttribute("data-paused","true");
  await map.locator(".adv-map-list__travel").nth(1).click();
  await expect(crossing).toContainText("THE MEMORY ARCHIVE");
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-dialog--pause")).toBeVisible();
  await expect(canvas).toHaveAttribute("data-paused","true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".adv-nearby")).toContainText("THE MEMORY ARCHIVE",{timeout:15_000});
  await expect(crossing).toHaveCount(0);
  await expect(page.locator(".adv-compass")).toBeVisible();
  await expect(page.locator(".adv-summon")).toBeVisible();
  await expect(canvas).toHaveAttribute("data-found","zhiji");
  const inspect=page.locator(".adv-nearby");
  await expect(inspect).toHaveAttribute("aria-keyshortcuts","E");
  await inspect.click();
  await expect(page.locator(".adv-dialog--inspection")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  await page.keyboard.press("h");
  await expect(inspect).toBeHidden();
  await page.keyboard.press("h");
  await expect(inspect).toBeVisible();
  await inspect.focus();
  await page.keyboard.press("m");
  await expect(map).toBeVisible();
});

test("the atlas opens ready for keyboard travel and keeps the walker clear of station names", async ({page}) => {
  await page.setViewportSize({width:801,height:600});
  await beginAdventure(page,"en");
  const map=page.locator(".adv-dialog--map");
  await page.keyboard.press("m");
  const dial=map.getByRole("slider");
  await expect(dial).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(dial).toHaveAttribute("aria-valuetext","THE MEMORY ARCHIVE");
  await expect(map.locator("article[aria-current=true]")).toContainText("Zhiji");
  await page.keyboard.press("Enter");
  await expect(page.locator(".adv-nearby")).toContainText("THE MEMORY ARCHIVE",{timeout:15_000});
  await page.keyboard.press("m");
  await expect(dial).toBeFocused();
  expect(await map.locator(".atlas-player").evaluate(player=>{
    const p=player.getBoundingClientRect();
    return [...player.closest(".field-atlas")!.querySelectorAll(".atlas-marker__caption")].every(label=>{
      const r=label.getBoundingClientRect();
      return p.right<r.left || p.left>r.right || p.top>r.bottom || p.bottom<r.top;
    });
  })).toBe(true);
  await page.keyboard.press("Escape");
  await expect(map).toBeHidden();
  await expect(page.locator(".adventure-canvas canvas")).toHaveAttribute("data-found","zhiji");
});

test("Continue returns to the last valley footing, including after a flight and a language switch", async ({page}) => {
  await beginAdventure(page);
  const canvas = page.locator(".adventure-canvas canvas");
  const nearby = page.locator(".adv-nearby");
  await travelToMarker(page, 1, /记忆档案馆/);
  await expect(canvas).toHaveAttribute("data-position", /^20\./);
  const position = await canvas.getAttribute("data-position");
  await callAndMountStarwing(page);
  await expect(page.locator(".adv-air")).toHaveAttribute("data-phase", "flying", {timeout: 15_000});
  await expect(canvas).not.toHaveAttribute("data-position", position!);

  await page.reload({waitUntil: "domcontentloaded"});
  await page.getByRole("button", {name: "继续探索翡翠星谷"}).click();
  await expect(nearby).toContainText("记忆档案馆", {timeout: 45_000});
  await expect(canvas).toHaveAttribute("data-position", position!);
  await expect(page.locator(".adv-air")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await page.locator("dialog.adv-dialog--pause").getByRole("link", {name:"English"}).click();
  await expect(page).toHaveURL(/\/en\?explore=1$/);
  await expect(nearby).toContainText("THE MEMORY ARCHIVE", {timeout:45_000});
  await expect(page.locator(".adv-progress small")).toHaveText(/1 \/ 3/);
  await expect(canvas).toBeFocused();
});
