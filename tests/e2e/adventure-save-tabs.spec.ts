import {expect, test, type Page} from "@playwright/test";
import {skipMetalOpening} from "./world-entry";

test.describe.configure({timeout: 180_000});

async function enter(page: Page) {
  const hud = page.locator(".adv-hud__mission");
  if (await hud.isVisible().catch(() => false)) return;
  await skipMetalOpening(page);
  await expect(hud).toBeVisible({timeout: 60_000});
}

async function travelAndDiscover(page: Page, markerIndex: number, name: RegExp) {
  await page.locator(".adv-hud__tools").getByRole("button", {name: /地图|MAP/}).click();
  const map = page.locator("dialog.adv-dialog--map");
  await expect(map).toBeVisible();
  const marker = map.locator(".atlas-marker").nth(markerIndex);
  await expect(marker).toHaveAccessibleName(name);
  await marker.locator(".atlas-marker__caption b").click();
  await expect(map).toBeHidden();
  const nearby = page.locator(".adv-nearby");
  await expect(nearby).toBeVisible({timeout: 60_000});
  await expect(nearby.locator("strong")).toHaveText(name, {timeout: 60_000});
  await expect(nearby.locator("em")).toHaveText(/按 E|PRESS E/);
  await page.keyboard.press("e");
  const dialog = page.locator("dialog.adv-dialog--project");
  await expect(dialog).toBeVisible({timeout: 20_000});
  await dialog.getByRole("button", {name: /关闭作品|Close project/}).click();
  await expect(dialog).toBeHidden();
}

async function resetThroughPause(page: Page) {
  await page.locator(".adv-desktop-pause").click();
  const pause = page.locator("dialog.adv-dialog--pause");
  await expect(pause).toBeVisible();
  await pause.getByRole("button", {name: /重新开始|RESTART/}).click();
  await page.getByRole("alert").getByRole("button", {name: /确定清除并开始|RESET & START/}).click();
  await expect(pause).toBeHidden();
  await expect(page.locator(".adv-progress small")).toHaveText(/0 \/ 3/, {timeout: 20_000});
}

test("two desktop tabs preserve, reset, and rediscover through real UI", async ({context, page}, testInfo) => {
  const a = page;
  const b = await context.newPage();
  const evidence: Record<string, unknown> = {steps: []};
  const steps = evidence.steps as unknown[];
  try {
    // Open both title pages before either enters, avoiding a saved-progress race.
    await Promise.all([a.goto("/zh", {waitUntil: "domcontentloaded"}), b.goto("/zh", {waitUntil: "domcontentloaded"})]);
    await Promise.all([enter(a), enter(b)]);
    steps.push({step: "both visitors entered", a: await a.locator(".adv-progress small").textContent(), b: await b.locator(".adv-progress small").textContent()});

    const aSignal = a.locator(".adv-storyline--signal");
    const bSignal = b.locator(".adv-storyline--signal");
    await expect(aSignal).toHaveAttribute("data-state", "waiting");
    await a.bringToFront();
    await a.keyboard.press("KeyQ");
    await expect(aSignal).toHaveAttribute("data-state", "received", {timeout: 12_000});
    await expect(bSignal).toHaveAttribute("data-state", "received", {timeout: 12_000});
    steps.push({step: "tab B observed the first wayfinder reply"});

    await travelAndDiscover(a, 0, /回声之环|THE ECHO CHAMBER/);
    steps.push({step: "tab A discovered PainBomber via atlas and E", a: await a.locator(".adv-progress small").textContent(), b: await b.locator(".adv-progress small").textContent()});
    await expect.poll(() => b.locator(".adv-progress small").textContent(), {timeout: 8_000}).toMatch(/1 \/ 3/);
    steps.push({step: "tab B live HUD observed tab A discovery", passed: true});

    await travelAndDiscover(b, 1, /记忆档案馆|THE MEMORY ARCHIVE/);
    await expect(a.locator(".adv-progress small")).toHaveText(/2 \/ 3/);
    // Each tab leaves the valley through the journal. B saves last.
    for (const tab of [a,b]) {
      await tab.locator(".adv-desktop-pause").click();
      await tab.locator("dialog.adv-dialog--pause").getByRole("link", {name: "文字版"}).click();
      await expect(tab.locator(".adv-text-hero")).toBeVisible();
    }
    for (const [tab, station] of [[a, /回声之环/], [b, /记忆档案馆/]] as const) {
      await tab.getByRole("link", {name: "直接进入雨林"}).click();
      await expect(tab.locator(".adv-nearby strong")).toHaveText(station, {timeout: 45_000});
      await expect(tab.locator(".adv-progress small")).toHaveText(/2 \/ 3/);
    }
    steps.push({step:"returning from the journal kept separate stations and both discoveries"});
    await a.reload({waitUntil:"domcontentloaded"});
    await enter(a);
    await expect(a.locator(".adv-nearby strong")).toHaveText(/回声之环/);
    await expect(a.locator(".adv-progress small")).toHaveText(/2 \/ 3/, {timeout:60_000});
    steps.push({step:"two distinct discoveries survived reload"});

    await resetThroughPause(a);
    steps.push({step: "tab A reset through pause UI", a: await a.locator(".adv-progress small").textContent(), b: await b.locator(".adv-progress small").textContent()});
    await expect.poll(() => b.locator(".adv-progress small").textContent(), {timeout: 8_000}).toMatch(/0 \/ 3/);
    await expect(aSignal).toHaveAttribute("data-state", "waiting");
    await expect(bSignal).toHaveAttribute("data-state", "waiting");
    steps.push({step: "tab B live HUD observed explicit reset", passed: true});

    await travelAndDiscover(b, 1, /记忆档案馆|THE MEMORY ARCHIVE/);
    steps.push({step: "tab B discovered Zhiji after reset via atlas and E", a: await a.locator(".adv-progress small").textContent(), b: await b.locator(".adv-progress small").textContent()});
    await a.reload({waitUntil: "domcontentloaded"});
    await enter(a);
    steps.push({step: "tab A reload observed persisted tab B discovery", a: await a.locator(".adv-progress small").textContent()});
    await expect(a.locator(".adv-progress small")).toHaveText(/1 \/ 3/);

    await travelAndDiscover(a, 2, /双界控制台|THE DUALITY STATION/);
    steps.push({step: "tab A renewed physical discovery after reset", a: await a.locator(".adv-progress small").textContent()});
    await expect(a.locator(".adv-progress small")).toHaveText(/2 \/ 3/);
    evidence.passed = true;
  } finally {
    evidence.final = {a: await a.locator(".adv-progress small").textContent().catch(() => null), b: await b.locator(".adv-progress small").textContent().catch(() => null)};
    await testInfo.attach("save-tabs-evidence", {body: JSON.stringify(evidence, null, 2), contentType: "application/json"});
    await b.close();
  }
});
