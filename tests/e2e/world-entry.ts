import {expect, type Page} from "@playwright/test";

/** Enter the official world through the real calibration ritual. */
export async function enterOfficialWorld(page: Page, path = "/zh?replay=1") {
  const target = new URL(path, "http://localhost");
  // The original renderer is an explicit comparison surface now that the
  // public homepage is the walkable AdventureRoot. Keep these historical
  // calibration tests pointed at the renderer they were written for.
  if (!target.searchParams.has("original") && !target.searchParams.has("stage") && !target.searchParams.has("review")) {
    target.searchParams.set("original", "1");
  }
  let releaseFonts!: () => void;
  const fontsReady = new Promise<void>(resolve => {releaseFonts = resolve;});
  await page.route("**/*.woff2", async route => {await fontsReady; await route.continue();});
  await page.goto(`${target.pathname}${target.search}`, {waitUntil: "domcontentloaded"});
  const ritual = page.locator(".arrival-ritual");
  const trigger = ritual.locator(".arrival-ritual__trigger");
  try {
    await expect(trigger).toBeVisible();
    await expect(trigger).toBeDisabled();
  } finally {releaseFonts();}
  await expect(trigger).toBeEnabled({timeout: 15_000});
  await trigger.click();
  await expect(ritual).toBeHidden({timeout: 2_000});
  return page.getByTestId("world-stage");
}

/** Wait for the name to accept input after the cinematic has played. */
export async function waitForMetalOpening(page: Page) {
  await chooseOpeningAudio(page);
  const host = page.locator(".adventure-canvas");
  await expect(host).toHaveAttribute("data-intro-interactive", "", {timeout: 30_000});
  return host;
}

/** Activate the real entry control when this visit presents a choice. */
export async function chooseOpeningAudio(page: Page, muted?: boolean) {
  const gate = page.locator(".adv-ritual[data-enter-gate]");
  if (!(await gate.isVisible())) return;
  const sound = gate.locator(".adv-ritual__sound");
  await expect(sound).toBeVisible({timeout:45_000});
  if (muted !== undefined && muted !== /^(开启声音|Enable sound)$/.test(await sound.getAttribute("aria-label") ?? "")) {
    await sound.click();
  }
  await gate.getByRole("button",{name:/^(开始|Start)$/}).click();
}

/** Use the title and prologue's public shortcut after the entry handlers are ready. */
export async function skipMetalOpening(page: Page) {
  const entry = page.locator(".adv-ritual[data-enter-gate][data-hydrated], .adv-gravity, .adv-hud__mission");
  await expect(entry.first()).toBeAttached({timeout: 30_000});
  if (!(await page.locator(".adv-hud__mission").isVisible())) await page.keyboard.press("Escape");
}

/** Hold the lazy world engine while letting the page and its input handlers hydrate. */
export async function holdEngineDownload(page: Page) {
  let finish!: (disconnect: boolean) => void;
  const gate = new Promise<boolean>(resolve => { finish = resolve; });
  let intercepted = false;
  await page.route(/\/_next\/static\/chunks\/.*\.js(?:\?.*)?$/, async route => {
    if (intercepted) return route.continue();
    const response = await route.fetch();
    const body = await response.body();
    if (body.includes("An explorable three-dimensional world")) {
      intercepted = true;
      if (await gate) return route.abort("internetdisconnected");
    }
    await route.fulfill({response, body});
  });
  return {release: () => finish(false), disconnect: () => finish(true), intercepted: () => intercepted};
}
