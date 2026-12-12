import {test, expect, type Page} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

type FormalWindow = {__world: {
  frame:number; dispatch(event:{type:string}):void;
  stage:{survey():{found:string[];sonars:unknown[]}; graphicsError():number; diagnostics:{variants:Record<string,string>;audioVoices:number;qualityTier?:number;qualityBucket?:string;qualityTiers?:Record<string,number>;sunShadow?:{ready:boolean;size:number;renders:number};stoneTextureReady?:boolean}}
}};

async function openWorld(page: Page, query = "") {
  const world = await enterOfficialWorld(page, `/zh?debug=1&replay=1${query}`);
  await expect(world).toHaveAttribute("data-phase", "name");
}

async function openReviewFocus(page: Page, focus: "land" | "meridian", query: string) {
  const world = await enterOfficialWorld(page, `/zh?debug=1&replay=1&review=1&reviewFocus=${focus}${query}`);
  await expect(world).toHaveAttribute("data-phase", "land");
  return world;
}

async function discover(page: Page, id: string) {
  await page.getByTestId("meridian-instrument").click();
  await page.locator(`[data-destination="${id}"]`).click();
  const marker = page.getByTestId("world-stage").locator(`[data-landmark="${id}"]`);
  await expect(marker).toBeVisible({timeout:15000});
  await marker.click();
  await expect(page.locator(".field-sheet[open]")).toBeVisible();
  await page.keyboard.press("Escape");
}

test("all three real destinations lead to a persistent finale and back", async ({page}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await openWorld(page);
  await page.getByRole("button", {name:/直接探索/}).click();
  await page.evaluate(() => (window as unknown as FormalWindow).__world.dispatch({type:"ALL_FOUND"}));
  await expect(page.getByTestId("world-stage")).toHaveAttribute("data-phase","land");
  for (const id of ["painbomber","zhiji","virtualpad"]) await discover(page,id);
  await expect(page.getByTestId("finale-contact")).toBeVisible({timeout:35000});
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.qualityBucket)).toBe("finale");
  const landTierAtFinale=await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.qualityTiers?.land);
  expect(landTierAtFinale).toBeDefined();
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.qualityTiers?.land)).toBe(landTierAtFinale);
  await expect(page.getByTestId("finale-contact").getByRole("link", {name:/zackshizhenyi/})).toHaveAttribute("href","mailto:zackshizhenyi@gmail.com");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("unknown-land:progress:v1")!).finaleSeen)).toBe(true);
  await page.getByTestId("finale-contact").getByRole("button", {name:/回到大陆|Return to the land/}).click();
  await expect(page.getByTestId("world-stage")).toHaveAttribute("data-phase","land");
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.qualityBucket)).toBe("land");
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.qualityTier)).toBe(landTierAtFinale);
  await page.goto("/zh?original=1&debug=1");
  await expect(page.getByTestId("world-stage")).toHaveAttribute("data-phase","land");
  await expect(page.locator(".ending-trigger")).toBeVisible();
  await page.getByTestId("meridian-instrument").click();
  await expect(page.locator("[data-destination][data-found=true]")).toHaveCount(3);
  await expect(page.locator(".ending-trigger")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ending-trigger")).toBeVisible();
  expect(errors).toEqual([]);
});

test("official scene restores a lost context and preserves discoveries", async ({page}) => {
  test.setTimeout(45000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await openWorld(page);
  await discover(page,"painbomber");
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.stoneTextureReady)).toBe(true);
  const shadowBefore=await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.sunShadow);
  expect(shadowBefore).toMatchObject({ready:true,renders:1});
  expect([1024,1536]).toContain(shadowBefore?.size);
  const canvas = page.getByTestId("world-stage").locator("canvas").first();
  await canvas.evaluate(element => {
    const gl=(element as HTMLCanvasElement).getContext("webgl2")!;
    const control=gl.getExtension("WEBGL_lose_context")!;
    Reflect.set(window,"__officialRestore",control);
    control.loseContext();
  });
  await expect(page.locator(".world-secret[role=status]")).toBeVisible();
  const stopped=await page.evaluate(()=>(window as unknown as FormalWindow).__world.frame);
  await page.waitForTimeout(200);
  expect(await page.evaluate(()=>(window as unknown as FormalWindow).__world.frame)).toBe(stopped);
  await page.evaluate(()=>Reflect.get(window,"__officialRestore").restoreContext());
  await expect(page.locator(".world-secret[role=status]")).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.survey().found??[])).toContain("painbomber");
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.stoneTextureReady)).toBe(true);
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.sunShadow?.ready)).toBe(true);
  const shadowAfter=await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.sunShadow);
  expect(shadowAfter).toMatchObject({ready:true,renders:1,size:shadowBefore?.size});
  await page.waitForTimeout(5200);
  await expect(page.getByTestId("static-world")).toHaveCount(0);
  expect(await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.graphicsError())).toBe(0);
  expect(errors).toEqual([]);
});

test("unrecovered official context yields a complete usable text edition",async ({page})=>{
  test.setTimeout(25000);
  await openWorld(page);
  await page.getByTestId("world-stage").locator("canvas").first().evaluate(element=>{
    (element as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  });
  const fallback=page.getByTestId("static-world");
  await expect(fallback).toBeVisible({timeout:10000});
  await expect(fallback.getByRole("link",{name:/PainBomber/})).toBeVisible();
  await expect(fallback.getByRole("link",{name:/zackshizhenyi/})).toBeVisible();
});

test("review choices retain the other two selected modules without changing progress",async({page})=>{
  await openWorld(page,"&review=1&name=orbital&land=rift&meridian=vernier");
  const bar=page.locator(".review-controls");
  await expect(bar.getByRole("link",{name:"磁场",exact:true})).toHaveAttribute("href",/name=magnetic&land=rift&meridian=vernier/);
  await bar.getByRole("link",{name:"磁场",exact:true}).click();
  await expect(page.getByTestId("world-stage")).toHaveAttribute("data-phase","name");
  const variants=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.variants);
  expect(variants).toEqual({name:"magnetic",land:"rift",meridian:"vernier"});
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.variants.name)).toBe("magnetic");
  await enterOfficialWorld(page, "/zh?debug=1&replay=1&review=1&reviewFocus=name&name=orbital&land=rift&meridian=vernier");
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.variants.name)).toBe("orbital");
  expect(await page.evaluate(()=>localStorage.getItem("unknown-land:progress:v1"))).toBeNull();
});

test("review focus enters the actual land and meridian modules", async ({page}) => {
  test.setTimeout(45_000);
  await openReviewFocus(page, "land", "&name=magnetic&land=rift&meridian=vernier");
  await expect(page.locator(".review-controls")).toBeVisible();
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.variants.land)).toBe("rift");

  await page.goto("/zh?original=1&debug=1&replay=1&review=1&reviewFocus=meridian&name=orbital&land=rift&meridian=vernier");
  const world = await enterOfficialWorld(page, "/zh?debug=1&replay=1&review=1&reviewFocus=meridian&name=orbital&land=rift&meridian=vernier");
  await expect(world).toHaveAttribute("data-phase", "land");
  await expect(page.locator("dialog.meridian-overlay[open]")).toBeVisible();
  await expect.poll(async()=>page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics.variants.meridian)).toBe("vernier");
});


test("rapid keyboard sonar remains bounded and does not leave the land",async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.message));
  await openWorld(page);
  await page.getByRole("button",{name:/直接探索/}).click();
  const canvas=page.getByTestId("world-stage").locator("canvas").first();
  await canvas.focus();
  for(let i=0;i<50;i++) await page.keyboard.press("Space");
  const sonars=await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.survey().sonars.length);
  expect(sonars).toBeGreaterThan(0);
  expect(sonars).toBeLessThanOrEqual(6);
  expect(await page.evaluate(()=>(window as unknown as FormalWindow).__world.stage.diagnostics.audioVoices)).toBeLessThanOrEqual(48);
  await expect(page.getByTestId("world-stage")).toHaveAttribute("data-phase","land");
  expect(errors).toEqual([]);
});

test.describe("portrait finale",()=>{
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  test("both languages keep the completed name, contacts and WeChat ID in the viewport",async({page},testInfo)=>{
    test.setTimeout(75000);
    // Isolate the end layout; the separate journey test discovers each real work.
    await page.addInitScript(()=>localStorage.setItem("unknown-land:progress:v1",JSON.stringify({found:["painbomber","zhiji","virtualpad"],introSeen:true,finaleSeen:false})));
    for(const locale of ["zh","en"]){
      await page.goto(`/${locale}?original=1`);
      const contact=page.getByTestId("finale-contact");
      await expect(contact).toBeVisible({timeout:35000});
      await page.waitForTimeout(1300);
      const bounds=await contact.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(844);
      await page.screenshot({path:testInfo.outputPath(`${locale}-finale.png`)});
      const copy = contact.getByRole("button", {name:/复制微信号|Copy WeChat ID/});
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {origin: new URL(page.url()).origin});
      await copy.click();
      await expect(contact.getByRole("status")).toHaveText(/已复制|Copied/);
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Jay_sz1");
      await expect(contact.locator(".wechat-id")).toHaveText("Jay_sz1");
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {configurable:true, value:undefined}));
      await copy.click();
      await expect(contact.getByRole("status")).toHaveText(/⌘C|Ctrl\+C/);
      expect(await page.evaluate(()=>getSelection()?.toString())).toBe("Jay_sz1");
      await expect(contact.locator(".wechat-id")).toHaveText("Jay_sz1");
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
  });
});
