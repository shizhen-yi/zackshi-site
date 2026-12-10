import {expect, test, type Page} from "@playwright/test";

type FinalWorld = {stage:{ending:number;diagnostics:{lastSimulatedCount:number};particles:number;validate():{finite:number;maxError:number};nameBounds():{outside:number;finite:number;count:number;min:number[];max:number[]};graphicsError():number}};

async function checkSeparation(page:Page) {
  const stage=page.getByTestId("world-stage"),contact=page.getByTestId("finale-contact");
  await expect(contact).toBeVisible();
  await page.waitForTimeout(1400);
  const result=await page.evaluate(()=>{
    const host=document.querySelector('[data-testid="world-stage"]')!;
    const contact=document.querySelector('[data-testid="finale-contact"]')!;
    const frame=host.getBoundingClientRect(),box=contact.getBoundingClientRect();
    const world=Reflect.get(window,"__world") as unknown as FinalWorld;
    const bounds=world.stage.nameBounds();
    return {bounds,simulated:world.stage.diagnostics.lastSimulatedCount,frame:{x:frame.x,y:frame.y,width:frame.width,height:frame.height},contact:{x:box.x,y:box.y,width:box.width,height:box.height},controls:[...contact.querySelectorAll('a,button,.wechat-id')].map(el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom};}),gl:world.stage.graphicsError()};
  });
  const nameTop=result.frame.y+(1-result.bounds.max[1])*.5*result.frame.height;
  const nameBottom=result.frame.y+(1-result.bounds.min[1])*.5*result.frame.height;
  expect(result.bounds.finite).toBe(result.bounds.count);
  expect(result.bounds.outside).toBe(0);
  expect(result.simulated).toBe(0);
  expect(nameTop).toBeGreaterThanOrEqual(result.frame.y+38);
  expect(nameBottom).toBeLessThan(result.contact.y-12);
  expect(result.contact.y+result.contact.height).toBeLessThanOrEqual(result.frame.y+result.frame.height);
  for(const control of result.controls){expect(control.left).toBeGreaterThanOrEqual(0);expect(control.right).toBeLessThanOrEqual(page.viewportSize()!.width);}
  expect(result.gl).toBe(0);
  await expect(stage).toHaveAttribute("data-phase","finale");
  return {...result,nameTop,nameBottom};
}

for(const locale of ["zh","en"]){
  test(`${locale} finale keeps GPU letters above contacts through desktop, portrait and short landscape resize`,async({page},testInfo)=>{
    test.setTimeout(65_000);
    const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
    page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text());});
    // Discovery is exercised by the separate full-journey test. Start from a
    // real saved discovery state here to isolate the GPU/DOM composition.
    await page.addInitScript(()=>localStorage.setItem("unknown-land:progress:v1",JSON.stringify({found:["painbomber","zhiji","virtualpad"],introSeen:true,finaleSeen:false})));
    await page.setViewportSize({width:1440,height:900});
    await page.goto(`/${locale}?original=1&debug=1`);
    await expect(page.getByTestId("finale-contact")).toBeVisible({timeout:35_000});
    const results=[];
    for(const [width,height] of [[1440,900],[1920,900],[768,1024],[390,844],[844,390],[631,688]]){
      await page.setViewportSize({width,height});
      results.push({width,height,...await checkSeparation(page)});
      await page.screenshot({path:testInfo.outputPath(`${locale}-${width}x${height}.png`)});
    }
    await testInfo.attach("GPU and contact bounds",{body:JSON.stringify(results,null,2),contentType:"application/json"});
    const final=await page.evaluate(()=>{const world=Reflect.get(window,"__world") as unknown as FinalWorld;return {count:world.stage.particles,validation:world.stage.validate()};});
    expect(final.validation.finite).toBe(final.count);
    expect(final.validation.maxError).toBeLessThan(.0001);
    expect(errors).toEqual([]);
  });
}
