import {expect, test} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

type Bounds={count:number;finite:number;outside:number;min:number[];max:number[]};
type World={stage:{nameBounds():Bounds;graphicsError():number}};

for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  test(`a sustained gravity hold stays in frame at ${viewport.width}px and releases into the journey`,async({page})=>{
    test.setTimeout(105_000);
    await page.setViewportSize(viewport);
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    const host=await enterOfficialWorld(page,"/zh?debug=1&replay=1&name=gravity");
    const box=await host.locator("canvas").first().boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height*.46);
    await page.mouse.down();
    await expect(host).toHaveAttribute("data-charged","true",{timeout:10_000});
    for(const delay of [0,3000,5000]){
      if(delay)await page.waitForTimeout(delay);
      const bounds=await page.evaluate(()=>(Reflect.get(window,"__world") as unknown as World).stage.nameBounds());
      expect(bounds.finite).toBe(bounds.count);
      expect(bounds.outside).toBe(0);
      expect(Math.max(...bounds.min.map(Math.abs),...bounds.max.map(Math.abs))).toBeLessThan(.96);
      await expect(host).toHaveAttribute("data-phase","name");
    }
    await page.mouse.up();
    await expect(host).toHaveAttribute("data-phase","transition");
    await expect(host).toHaveAttribute("data-phase","land",{timeout:85_000});
    expect(await page.evaluate(()=>(Reflect.get(window,"__world") as unknown as World).stage.graphicsError())).toBe(0);
    expect(errors).toEqual([]);
  });
}
