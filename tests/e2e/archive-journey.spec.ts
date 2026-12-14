import {expect, test, type Locator, type Page} from "@playwright/test";
import {skipMetalOpening} from "./world-entry";

test.describe.configure({timeout: 120_000});

const journeyByLocale = {
  zh: ["2026.07 — 至今", "华为 · 深圳坂田", "研发业务自动化与竞品分析 Agent", "长文档 AIGC Agent", "产品发布红蓝对抗评测 Agent", "部门级共享 RAG 知识底座", "跨组织研发数据协同平台", "丰田互联 · 日本东京", "CitySim-Assistant 仿真决策 Agent", "MSFP-Shield 多模态数据合规网关", "日本东洋大学 · 东京", "工商管理本科"],
  en: ["Jul 2026 — present", "Huawei · Bantian, Shenzhen", "R&D automation and competitor-analysis Agent", "Long-document AIGC Agent", "Product-launch red-team evaluation Agent", "Department-wide shared RAG foundation", "Cross-organization R&D data collaboration platform", "Toyota Connected · Tokyo", "CitySim-Assistant simulation decision Agent", "MSFP-Shield multimodal data-compliance gateway", "Toyo University · Tokyo", "Business Administration undergraduate"],
} as const;

const worksByLocale = {
  zh: ["PainBomber", "智记 Zhiji", "VirtualPad"],
  en: ["PainBomber", "Zhiji", "VirtualPad"],
} as const;

const workHrefs = [
  "https://github.com/shizhen-yi/PainBomber",
  "https://github.com/shizhen-yi/zhiji-public",
  "https://github.com/shizhen-yi/VirtualPad",
] as const;

async function beginAdventure(page: Page, locale: "zh" | "en") {
  await page.goto(`/${locale}`, {waitUntil: "domcontentloaded"});
  await skipMetalOpening(page);
  const about = page.locator(".adv-hud__tools").getByRole("button", {name: locale === "zh" ? "关于" : "ABOUT"});
  await expect(about).toBeVisible({timeout: 60_000});
}

async function assertJourney(archive: Locator, locale: "zh" | "en") {
  const journey = archive.locator(".adv-journey");
  await expect(journey).toBeVisible();
  await expect(journey.locator(".adv-journey__item")).toHaveCount(10);
  for (const title of journeyByLocale[locale]) await expect(journey).toContainText(title);
}

async function assertWorksAndContact(scope: Locator, locale: "zh" | "en") {
  for (const work of worksByLocale[locale]) await expect(scope).toContainText(work);
  for (const href of workHrefs) await expect(scope.locator(`a[href="${href}"]`)).toBeVisible();
  await expect(scope.locator('a[href="mailto:zackshizhenyi@gmail.com"]')).toBeVisible();
  await expect(scope.locator('a[href="https://github.com/shizhen-yi"]')).toBeVisible();
  await expect(scope.getByText("Jay_sz1", {exact: true})).toBeVisible();
}

async function checkArchiveNavigation(page: Page, archive: Locator) {
  const url = page.url();
  const nav = page.locator(".adv-archive-links button");
  await nav.nth(2).press("Enter");
  await expect(archive.locator("#contact")).toBeFocused();
  await expect(archive.locator(".field-contact__qr")).toBeInViewport({ratio: 1});
  await expect(archive.locator('a[href^="mailto:"]')).toBeInViewport({ratio: 1});
  // Moving the inner reading column must not scroll the dial off screen.
  await expect(page.locator(".field-atlas__svg")).toBeInViewport({ratio: .95});
  await nav.first().click();
  await expect(archive.locator("h3[tabindex]")).toBeFocused();
  await nav.nth(1).click();
  await expect(archive.locator("#projects")).toBeFocused();
  await expect(archive.locator("[data-work-preview]").first()).toBeInViewport();
  await expect(page).toHaveURL(url);
}

test("the zh personal archive opens its journey from About and the Meridian archive", async ({page}) => {
  await beginAdventure(page, "zh");

  const aboutButton = page.locator(".adv-hud__tools").getByRole("button", {name: "关于"});
  await aboutButton.click();
  const about = page.locator("dialog.adv-dialog--about");
  await expect(about).toBeVisible();
  await about.getByRole("button", {name: "查看个人经历"}).click();

  const map = page.locator("dialog.adv-dialog--map");
  const archive = map.locator(".adv-atlas-archive");
  await expect(map).toBeVisible();
  await checkArchiveNavigation(page, archive);
  await assertJourney(archive, "zh");
  await assertWorksAndContact(archive, "zh");
  const demo = archive.locator('[data-work-preview="virtualpad"]');
  await demo.click();
  await expect(page.locator("dialog.adv-dialog--project .adv-sample-pad")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(demo).toBeFocused();

  await map.getByRole("button", {name: "返回信标"}).click();
  const archiveButton = page.getByRole("button", {name: "打开 Zack Shi 个人档案"});
  await expect(archiveButton).toBeFocused();
  await expect(archiveButton).toHaveAttribute("aria-expanded", "false");
  await archiveButton.press("Enter");
  await expect(map.locator(".adv-atlas-archive")).toBeVisible();
  await expect(archiveButton).toHaveAttribute("aria-expanded", "true");
  await expect(map.locator("h3").filter({hasText: "旅人手记"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(map).toBeVisible();
  await expect(archive).toBeHidden();
  await expect(archiveButton).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(map).toBeHidden();
  await expect(aboutButton).toBeFocused();
});

test("About focus returns to its opener and the text edition keeps the bilingual archive", async ({page}) => {
  await beginAdventure(page, "en");

  const aboutButton = page.locator(".adv-hud__tools").getByRole("button", {name: "ABOUT"});
  await aboutButton.focus();
  await aboutButton.press("Enter");
  const about = page.locator("dialog.adv-dialog--about");
  await expect(about).toBeVisible();
  await about.getByRole("button", {name: "View experience"}).click();
  const enArchive = page.locator("dialog.adv-dialog--map .adv-atlas-archive");
  await expect(enArchive).toBeVisible();
  await checkArchiveNavigation(page, enArchive);
  await assertJourney(enArchive, "en");
  await assertWorksAndContact(enArchive, "en");
  await page.keyboard.press("Escape");
  const map = page.locator("dialog.adv-dialog--map");
  await expect(map).toBeVisible();
  await expect(enArchive).toBeHidden();
  await expect(map.locator(".field-atlas__archive")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(map).toBeHidden();
  await expect(aboutButton).toBeFocused();

  for (const locale of ["zh", "en"] as const) {
    await page.goto(`/${locale}?text=1`, {waitUntil: "domcontentloaded"});
    const fallback = page.locator(".adv-text-fallback");
    await expect(fallback).toBeVisible({timeout: 30_000});
    await assertJourney(fallback, locale);
    await assertWorksAndContact(fallback, locale);
  }
});

test("desktop no-JavaScript text links serve the complete zh/en archive without starting the world", async ({page}) => {
  const browser = page.context().browser();
  expect(browser).not.toBeNull();
  const noJs = await browser!.newContext({javaScriptEnabled: false, viewport: {width: 1440, height: 900}});
  const staticPage = await noJs.newPage();
  const baseURL = process.env.WORLD_BASE_URL ?? "http://127.0.0.1:3102";
  const glbRequests: string[] = [];
  staticPage.on("request", request => {
    if (/\.glb(?:[?#]|$)/i.test(request.url())) glbRequests.push(request.url());
  });

  try {
    for (const locale of ["zh", "en"] as const) {
      glbRequests.length = 0;
      await staticPage.goto(new URL(`/${locale}`, baseURL).toString(), {waitUntil: "domcontentloaded"});
      const textLink = staticPage.getByRole("link", {name: locale === "zh" ? "文字版" : "TEXT"});
      await expect(textLink).toBeVisible();
      await textLink.click();
      await staticPage.waitForLoadState("domcontentloaded");

      const fallback = staticPage.locator(".adv-text-fallback");
      await expect(fallback).toBeVisible();
      const opening = fallback.getByRole("link", {name: locale==="zh" ? /观看 3D 开场/ : /WATCH THE 3D OPENING/});
      await expect(opening).toBeVisible();
      await expect(opening).toHaveAttribute("href", `/${locale}?replay=1`);
      await assertJourney(fallback, locale);
      await assertWorksAndContact(fallback, locale);
      await expect(fallback.locator(".contact-copy:visible")).toHaveCount(0);
      await expect(staticPage.locator(".adventure-canvas canvas")).toHaveCount(0);
      await expect(staticPage.locator(".arrival-ritual, .adv-ritual")).toHaveCount(0);
      expect(glbRequests, `${locale} text edition requested a GLB`).toEqual([]);
    }
  } finally {
    await noJs.close();
  }
});

test("text readers can try each project in place and return from the rainforest", async ({page}) => {
  const worldAssets:string[]=[];
  page.on("request",request=>{
    if (/\.(glb|ktx2|mp3|ogg|wav)(\?|$)/i.test(request.url())) worldAssets.push(request.url());
  });
  await page.goto("/zh?text=1#journey");
  const first=page.locator("#journey details").first();
  await first.locator("summary").press("Enter");
  await expect(first.locator("p")).toBeVisible();
  await page.locator('a[href="#projects"]').click();
  const works=page.locator(".adv-text-fallback .field-work");
  const dialog=page.locator(".adv-dialog--project");
  for (const [index,href] of workHrefs.entries()) {
    const open=works.nth(index).getByRole("button",{name:/体验作品/});
    await expect(open).toBeInViewport();
    await open.focus();
    const before=await page.evaluate(()=>scrollY);
    await open.press("Enter");
    await expect(dialog.getByRole("link",{name:"查看源码"})).toHaveAttribute("href",href);
    if (index===1) {
      await dialog.getByRole("button",{name:"拆成日程"}).click();
      await expect(dialog.getByRole("status")).toContainText("09:00");
    }
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    await expect(page).toHaveURL(/text=1#projects$/);
    expect(await page.evaluate(()=>scrollY)).toBe(before);
  }
  // The #projects entry came from an anchor. Forward should reopen the last
  // preview in place, preserving expanded sections and the original trigger.
  await page.goForward();
  await expect(dialog.getByRole("heading",{name:"VirtualPad"})).toBeVisible();
  await expect(page).toHaveTitle("VirtualPad · Zack Shi");
  await page.goBack();
  await expect(page).toHaveURL(/text=1#projects$/);
  await expect(works.last().getByRole("button",{name:/体验作品/})).toBeFocused();
  await expect(first.locator("p")).toBeVisible();
  expect(worldAssets).toEqual([]);
  await page.getByRole("link",{name:"直接进入雨林"}).click();
  await expect(page).toHaveURL(/\/zh\?explore=1$/);
  await expect(page.locator(".adv-summon")).toBeVisible({timeout:60_000});
  await page.goBack();
  await expect(page.locator(".adv-text-fallback")).toBeVisible();
  await expect(page).toHaveURL(/text=1#projects$/);
  await page.getByRole("link",{name:"English",exact:true}).click();
  await expect(page).toHaveURL("/en?text=1#projects");
  await expect(page.locator("#projects")).toBeInViewport();
  await expect(page.locator(".adventure-canvas canvas")).toHaveCount(0);
});

for (const locale of ["zh", "en"]) {
  test(`text project links survive reload, preserve the journal and use one history entry (${locale})`, async ({page}) => {
    await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{
      writeText:async(text:string)=>{sessionStorage.setItem("test-copy",text);}
    }}));
    const assets:string[]=[];
    page.on("request", r => {if (/\.(glb|ktx2|hdr|mp3|ogg|wav)(\?|$)/i.test(r.url())) assets.push(r.url());});
    const base=`/${locale}?text=1&ref=journal`;
    const project=page.locator(".adv-dialog--project");
    const open=page.locator('[data-work-preview="painbomber"]');
    await page.goto(base+"#projects");
    await open.click();
    await project.getByRole("textbox").fill("draft for Friday");
    const share=project.getByRole("button",{name:/复制作品链接|Copy project link/});
    await share.click();
    const source=new URL(page.url()).origin;
    expect(await page.evaluate(()=>sessionStorage.getItem("test-copy"))).toBe(source+`/${locale}?text=1&project=painbomber#projects`);
    await expect(project.getByRole("textbox")).toHaveValue("draft for Friday");
    expect(await page.evaluate(()=>"__THREE__" in window)).toBe(false);
    await expect(page).toHaveURL(base+"&project=painbomber#projects");
    await project.getByRole("button",{name:/Zhiji/}).click();
    await share.press("Enter");
    expect(await page.evaluate(()=>sessionStorage.getItem("test-copy"))).toBe(source+`/${locale}?text=1&project=zhiji#projects`);
    await expect(page).toHaveTitle(/Zhiji · Zack Shi/);
    const link=base+"&project=zhiji#projects";
    await expect(page).toHaveURL(link);
    await project.getByRole("button",{name:/联系 Zack|Contact Zack/}).click();
    await expect(page.locator(".adv-dialog--about")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(base+"#projects");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(page).toHaveTitle(/^Zack Shi · /);
    await page.goForward();
    await expect(project.getByRole("heading",{name:/Zhiji/})).toBeVisible();
    await page.reload();
    await expect(project.getByRole("heading",{name:/Zhiji/})).toBeVisible();
    await expect(page).toHaveURL(link);
    await project.locator(".adv-close").click();
    await expect(page).toHaveURL(base+"#projects");
    await page.goto(base+"&project=virtualpad");
    await expect(project.getByRole("heading",{name:"VirtualPad"})).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(base);
    await expect(page.locator('[data-work-preview="virtualpad"]')).toBeFocused();
    await page.goto(base+"&project=unknown#projects");
    await expect(page).toHaveURL(base+"#projects");
    await expect(project).toBeHidden();
    expect(assets).toEqual([]);
    expect(await page.evaluate(()=>localStorage.getItem("unknown-land:progress:v1"))).toBeNull();
  });
}

test("home projects share one history entry and return to the original opening",async({page})=>{
  await page.goto("/en?text=1");
  const home="/zh?ref=home";
  await page.goto(home,{waitUntil:"domcontentloaded"});
  const projects=page.locator(".adv-ritual[data-hydrated] [data-work]");
  const work=page.locator(".adv-dialog--project");
  const length=await page.evaluate(()=>history.length);
  await projects.press("Enter");
  await work.getByRole("button",{name:/Zhiji/}).click();
  await expect(page).toHaveURL(home+"&project=zhiji");
  expect(await page.evaluate(()=>history.length)).toBe(length+1);
  await work.getByRole("button",{name:"联系 Zack"}).click();
  await expect(page.locator(".adv-dialog--about")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(home);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(projects).toBeFocused();
  await page.goForward();
  await expect(work.getByRole("heading",{name:/Zhiji/})).toBeVisible();
  await page.reload();
  await work.locator(".adv-close").click();
  await expect(page).toHaveURL(home);
  await expect(projects).toBeFocused();
  await expect(page.locator(".adv-begin")).toBeVisible({timeout:30_000});
});

for(const text of [false,true]){
  test(`the alternate language opens the current project without taking a draft (text=${text})`,async({page})=>{
    const start=text?"/en?text=1&ref=home&project=zhiji#projects":"/zh?project=zhiji&ref=home";
    const dest=text?"/zh?text=1&project=painbomber#projects":"/en?project=painbomber";
    await page.setViewportSize({width:810,height:610});
    await page.goto(start);
    const work=page.locator(".adv-dialog--project");
    await work.getByRole("button",{name:/PainBomber/}).click();
    const draft=work.getByRole("textbox");
    await draft.fill("private draft");
    const alternate=work.getByRole("link",{name:text?/中文/:/English/});
    await expect(alternate).toHaveAttribute("href",dest);
    const popup=page.waitForEvent("popup");
    await alternate.click();
    const other=await popup;
    await expect(other).toHaveURL(dest);
    const preview=other.locator(".adv-dialog--project");
    await expect(preview.getByRole("button",{name:text?"联系 Zack":"Contact Zack"})).toBeVisible();
    await expect(preview.getByRole("textbox")).not.toHaveValue("private draft");
    expect(await other.evaluate(()=>!!window.opener||"__THREE__" in window)).toBe(false);
    if(text){
      await other.keyboard.press("Escape");
      await expect(other).toHaveURL("/zh?text=1#projects");
      await expect(other.locator("#projects")).toBeInViewport();
    }
    await other.close();
    await expect(draft).toHaveValue("private draft");
    expect(await page.evaluate(()=>"__THREE__" in window)).toBe(false);
  });
}

test("shared works keep the demo and contacts usable before the world loads",async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async(text:string)=>{sessionStorage.setItem("test-copy",text);}
    }});
  });
  const assets:string[]=[];
  page.on("request", r=>{if(/\.(glb|ktx2|hdr|mp3|ogg|wav)(\?|$)/i.test(r.url()))assets.push(r.url());});
  await page.goto("/zh?project=zhiji");
  const project=page.locator(".adv-dialog--project"), about=page.locator(".adv-dialog--about");
  await project.locator(".adv-split").click();
  const afternoon=project.locator(".adv-schedule button").last();
  await afternoon.click();
  const contact=project.getByRole("button",{name:"联系 Zack"});
  await contact.click();
  const email=about.getByRole("button",{name:"复制邮箱"});
  const wechat=about.getByRole("button",{name:"复制微信号"});
  await expect(email).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const before=await email.boundingBox();
  await wechat.press("Enter");
  await expect(about.getByRole("status")).toHaveText("已复制");
  expect(await page.evaluate(()=>sessionStorage.getItem("test-copy"))).toBe("Jay_sz1");
  await email.press("Enter");
  expect(await page.evaluate(()=>sessionStorage.getItem("test-copy"))).toBe("zackshizhenyi@gmail.com");
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  for(const [button,value] of [[wechat,"Jay_sz1"],[email,"zackshizhenyi@gmail.com"]] as const){
    await button.click();
    await expect(button.locator("kbd")).toHaveText(/⌘C|Ctrl\+C/);
    expect(await page.evaluate(()=>getSelection()?.toString())).toBe(value);
    expect(await email.boundingBox()).toEqual(before);
  }
  await page.keyboard.press("Escape");
  await expect(contact).toBeFocused();
  const copy=project.getByRole("button",{name:"复制作品链接"});
  await copy.press("Enter");
  const selected=project.getByRole("textbox",{name:"作品链接"});
  await expect(selected).toBeFocused();
  expect(await selected.evaluate((node:HTMLInputElement)=>node.value.slice(node.selectionStart!,node.selectionEnd!)))
    .toBe(new URL("/zh?project=zhiji",page.url()).href);
  await page.keyboard.press("Escape");
  await expect(copy).toBeFocused();
  await expect(afternoon).toHaveAttribute("aria-pressed","true");
  expect(await page.evaluate(()=>"__THREE__" in window)).toBe(false);
  expect(assets).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/zh");
  await expect(page.locator(".adventure-canvas canvas")).toBeAttached({timeout:30_000});
});

test("About opens the matching case without losing the demo or loading a second world", async ({page}) => {
  await page.goto("/zh?text=1&project=painbomber#projects");
  const demo=page.locator(".adv-dialog--project");
  await demo.getByRole("textbox").fill("周五交稿");
  await demo.getByRole("button",{name:"联系 Zack"}).click();
  const profile=page.locator(".adv-dialog--about");
  for (const [employer,id,title] of [["华为","manual","Long-document"],["丰田互联","citysim","CitySim-Assistant"]]) {
    const popup=page.waitForEvent("popup");
    await profile.getByRole("link",{name:new RegExp(employer)}).click();
    const study=await popup;
    await expect(study).toHaveURL(`/zh?text=1#${id}`);
    await expect(study.locator(`details[open] #${id}`)).toBeInViewport({ratio:1});
    await study.getByRole("link",{name:"English",exact:true}).click();
    await expect(study).toHaveURL(`/en?text=1#${id}`);
    await expect(study.locator("details[open] summary")).toContainText(title);
    await expect(study.locator(`#${id}`)).toBeInViewport({ratio:1});
    await expect(study.locator("canvas")).toHaveCount(0);
    await study.close();
    await expect(profile).toBeVisible();
  }
  await profile.getByRole("button",{name:"关闭关于"}).click();
  await expect(demo.getByRole("textbox")).toHaveValue("周五交稿");
});

test("a shared profile opens its work history without the valley and returns focus to the entrance", async ({page}) => {
  const assets:string[]=[];
  page.context().on("request", r=>{
    if (/\.(glb|ktx2?|hdr|mp3|ogg|wav)(\?|$)|adventure-landscape\.bin/i.test(r.url())) assets.push(r.url());
  });
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await page.goto("/zh?about=1&ref=resume");
  const profile=page.locator(".adv-dialog--about");
  await expect(profile).toBeVisible();
  await expect(page).toHaveTitle(/师贞祎.*AI 产品经理/);
  await expect(profile.getByRole("link",{name:"English"})).toHaveAttribute("href","/en?about=1");
  const share=profile.getByRole("button",{name:"复制名片链接"});
  await share.click();
  const address=profile.getByRole("textbox",{name:"名片链接"});
  await expect(address).toHaveValue(new URL("/zh?about=1",page.url()).href);
  await address.press("Escape");
  await expect(share).toBeFocused();
  const opened=page.waitForEvent("popup");
  await profile.getByRole("link",{name:"查看个人经历与项目"}).click();
  const notes=await opened;
  await expect(notes).toHaveURL("/zh?text=1#journey");
  await expect(notes.locator("#journey")).toBeInViewport();
  await assertJourney(notes.locator(".field-index"),"zh");
  await notes.close();
  expect(assets).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/zh?ref=resume");
  await expect(page.locator(".adv-ritual [data-about]")).toBeFocused();
  await expect(page.locator(".adv-begin")).toBeVisible({timeout:30_000});
});
