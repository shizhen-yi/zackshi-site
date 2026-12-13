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

test("project cards use the translated work and a clean address before hydration", async ({request})=>{
  for(const locale of ["zh","en"]){
    for(const id of ["painbomber","zhiji","virtualpad"]){
      const name=id==="zhiji"?(locale==="zh"?"智记 Zhiji":"Zhiji"):id==="painbomber"?"PainBomber":"VirtualPad";
      const response=await request.get(`/${locale}?project=${id}&debug=1&replay=1`,{headers:{"User-Agent":"Twitterbot/1.0"}});
      const head=(await response.text()).split("</head>")[0];
      const url=`https://zackshi.online/${locale}?project=${id}`;
      const image=`/images/projects/social/${id}-${locale}.jpg`;
      expect(head).toContain(`<title>${name} · Zack Shi</title>`);
      expect(head).toContain(`rel="canonical" href="${url}"`);
      expect(head).toContain(`property="og:url" content="${url}"`);
      expect(head).toContain(`property="og:image" content="https://zackshi.online${image}"`);
      expect(head).toContain(`name="twitter:image" content="https://zackshi.online${image}"`);
      expect((await request.get(image)).headers()["content-type"]).toBe("image/jpeg");
    }
  }
});

test.describe("shared profiles without JavaScript",()=>{
  test.use({javaScriptEnabled:false});
  for(const locale of ["zh","en"]){
    test(`${locale} presents the profile, contact links and localized cover before scripts run`,async({page,request})=>{
      const path=`/${locale}?about=1`;
      const response=await request.get(path+"&ref=share",{headers:{"User-Agent":"Twitterbot/1.0"}});
      const head=(await response.text()).split("</head>")[0];
      const image=`/images/projects/social/profile-${locale}.jpg`;
      expect(head).toContain(`rel="canonical" href="https://zackshi.online${path}"`);
      expect(head).toContain(`property="og:image" content="https://zackshi.online${image}"`);
      expect(head).toContain(`name="twitter:image" content="https://zackshi.online${image}"`);
      expect(head).toContain(`property="og:image:alt" content="${locale==="zh"?"师贞祎，AI 产品经理":"Zack Shi, AI Product Manager"}`);
      expect((await request.get(image)).headers()["content-type"]).toBe("image/jpeg");
      await page.goto(path);
      const card=page.locator(".adv-dialog--about");
      await expect(card.getByRole("heading",{name:locale==="zh"?"师贞祎":"Zack Shi"})).toBeInViewport();
      await expect(card.locator('a[href^="mailto:"]')).toBeInViewport();
      await expect(card.locator("button:visible")).toHaveCount(0);
      await expect(card.locator(".adv-about-journey")).toHaveAttribute("href",`/${locale}?text=1#journey`);
    });
  }
});
