import {expect, test} from "@playwright/test";
import {enterOfficialWorld} from "./world-entry";

type World = {frame:number; stage:{
  particles:number;
  diagnostics:{cachedLand:boolean;lastSimulatedCount:number};
  validate():{finite:number;arrived:number;maxError:number};
  readParticle(id:number):number[];
  seek(seconds:number):void;
  resume():void;
  graphicsError():number;
  survey():{sonars:unknown[]};
}};

test("settled particles retain their positions while exploration, seeking and replay continue", async ({page}) => {
  test.setTimeout(45_000);
  const errors:string[]=[];
  page.on("pageerror", error => errors.push(error.message));
  const host=await enterOfficialWorld(page,"/zh?debug=1&replay=1");
  await page.locator(".skip-intro").click();
  await expect(host).toHaveAttribute("data-phase","land");
  await expect.poll(()=>page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.diagnostics.lastSimulatedCount)).toBe(0);
  const before=await page.evaluate(()=>{
    const world=Reflect.get(window,"__world") as World;
    const ids=[0,997,8191,32767,51999,world.stage.particles-1];
    return {frame:world.frame,ids,positions:ids.map(id=>world.stage.readParticle(id)),validation:world.stage.validate(),count:world.stage.particles};
  });
  expect(before.validation.finite).toBe(before.count);
  expect(before.validation.arrived).toBe(before.count);
  expect(before.validation.maxError).toBeLessThan(.0001);

  const canvas=host.locator("canvas").first();
  await canvas.click({position:{x:420,y:420}});
  await page.mouse.wheel(0,500);
  await expect.poll(()=>page.evaluate(()=>(Reflect.get(window,"__world") as World).frame)).toBeGreaterThan(before.frame+10);
  const after=await page.evaluate(ids=>{
    const world=Reflect.get(window,"__world") as World;
    return {positions:ids.map(id=>world.stage.readParticle(id)),sonars:world.stage.survey().sonars.length};
  },before.ids);
  expect(after.positions).toEqual(before.positions);
  expect(after.sonars).toBeGreaterThan(0);

  await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.seek(6.3));
  await expect(host).toHaveAttribute("data-phase","transition");
  expect(await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.diagnostics.cachedLand)).toBe(false);
  await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.seek(11.5));
  const restored=await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.validate());
  expect(restored.arrived).toBe(before.count);
  expect(restored.maxError).toBeLessThan(.0001);
  await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.resume());

  await host.locator("#replay").click();
  await expect(host).toHaveAttribute("data-phase","name");
  await expect.poll(()=>page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.diagnostics.lastSimulatedCount)).toBe(before.count);
  expect(await page.evaluate(()=>(Reflect.get(window,"__world") as World).stage.graphicsError())).toBe(0);
  expect(errors).toEqual([]);
});
