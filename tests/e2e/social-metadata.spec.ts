import {expect, test} from "@playwright/test";

for (const [locale, name, alt] of [
  ["zh", "翡翠星谷", "翡翠星谷：探索者走在外星雨林的石拱与浅泉之间"],
  ["en", "Emerald Star Valley", "Emerald Star Valley: an explorer walks between a stone arch and a spring in an alien rainforest"],
] as const) {
  test(`${locale} serves its localized social cover metadata`, async ({request}) => {
    const response = await request.get(`/${locale}`);
    expect(response.ok()).toBe(true);
    const html = await response.text();
    const image = `/images/og-image-${locale}.jpg?v=emerald-star-valley`;
    expect(html).toContain(`<title>Zack Shi · ${name}</title>`);
    expect(html).toContain(`content="https://zackshi.online${image}"`);
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain(`property="og:image:alt" content="${alt}"`);
    const cover = await request.get(image);
    expect(cover.ok()).toBe(true);
    expect(cover.headers()["content-type"]).toBe("image/jpeg");
  });

  test(`${locale} uses the current world name at entry and in the text edition`, async ({page}) => {
    await page.goto(`/${locale}?replay=1`);
    await expect(page.locator(".adv-ritual__kicker")).toHaveText(`ZACK SHI / ${name.toUpperCase()}`);

    await page.goto(`/${locale}?text=1`);
    const textEdition = page.locator(".adv-text-fallback");
    await expect(textEdition.getByRole("heading", {name, exact: true})).toBeVisible();
  });
}
