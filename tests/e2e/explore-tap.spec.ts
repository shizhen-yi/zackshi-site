import {expect,test} from "@playwright/test";
import {skipMetalOpening} from "./world-entry";

test.describe.configure({timeout:120_000});

test("desktop exploration separates aimed clicks from drags, sky and keyboard scans",async({page})=>{
  await page.goto("/zh?debug=1",{waitUntil:"domcontentloaded"});
  await skipMetalOpening(page);
  await expect(page.locator(".adv-hud__mission")).toBeVisible({timeout:45_000});
  const canvas=page.locator(".adventure-canvas canvas");
  const box=await canvas.boundingBox();
  if(!box)throw new Error("Adventure canvas has no desktop bounds");
  const snapshot=()=>canvas.evaluate(node=>{
    const element=node as HTMLCanvasElement;
    return {
      sonar:JSON.parse(element.dataset.sonar||"{}") as {sentAt:number;activePulses:{x:number;z:number}[]},
      survey:JSON.parse(element.dataset.survey||"{}") as {hit?:boolean;point?:[number,number,number]},
      position:(element.dataset.position||"").split(",").map(Number),
    };
  });
  const waitForNoPulse=async(before:number)=>{
    // Debug attributes publish at 10Hz. Let two fresh samples pass before
    // accepting that a gesture stayed silent.
    await page.waitForTimeout(250);
    await expect.poll(async()=> (await snapshot()).sonar.sentAt,{timeout:3_000,intervals:[40]}).toBe(before);
  };
  const initial=(await snapshot()).sonar.sentAt;

  const homeX=box.x+box.width*.5;
  const homeY=box.y+box.height*.5;
  // A slow cumulative drag is still a drag even when each individual move is
  // only 3px. Release it away from the starting point.
  await page.mouse.move(homeX,homeY);
  await page.mouse.down();
  for(let i=1;i<=9;i+=1)await page.mouse.move(box.x+box.width*.5+i*3,box.y+box.height*.5);
  await page.mouse.up();
  await waitForNoPulse(initial);

  // A separate out-and-back gesture must also remain a drag when it releases
  // exactly where it began.
  await page.mouse.move(homeX,homeY);
  await page.mouse.down();
  for(let i=1;i<=9;i+=1)await page.mouse.move(homeX+i*3,homeY);
  for(let i=8;i>=0;i-=1)await page.mouse.move(homeX+i*3,homeY);
  await page.mouse.up();
  await waitForNoPulse(initial);

  // A sky click has no valid surface target and therefore cannot emit.
  const skyX=box.x+box.width*.36;
  const skyY=box.y+8;
  expect(await canvas.evaluate((c, point)=>document.elementFromPoint(point.x,point.y)===c,{x:skyX,y:skyY})).toBe(true);
  await page.mouse.move(skyX,skyY);
  await expect.poll(async()=> (await snapshot()).survey.hit??false,{timeout:2_000,intervals:[40]}).toBe(false);
  await page.mouse.click(skyX,skyY);
  await waitForNoPulse(initial);

  // Find a real terrain hit with the actual mouse, then click that same point.
  // This uses no synthetic DOM event, so the test exercises pointer routing.
  let terrain:{x:number;y:number;point:[number,number,number]}|null=null;
  for(let y=box.y+box.height*.48;y<box.y+box.height*.9&&!terrain;y+=18){
    await page.mouse.move(box.x+box.width*.5,y);
    let point:[number,number,number]|undefined;
    await expect.poll(async()=>{
      const state=await snapshot();
      point=state.survey.hit?state.survey.point:undefined;
      return Boolean(point);
    },{timeout:500,intervals:[40]}).toBe(true).catch(()=>{});
    if(point)terrain={x:box.x+box.width*.5,y,point};
  }
  expect(terrain).not.toBeNull();
  // Losing capture while a button is held cancels that gesture.
  await page.mouse.down();
  await expect.poll(()=>canvas.evaluate(c=>JSON.parse((c as HTMLElement).dataset.input??"{}").pointer)).toEqual(expect.any(Number));
  await canvas.evaluate(c=>{const id=JSON.parse((c as HTMLElement).dataset.input!).pointer; c.releasePointerCapture(id);});
  await page.mouse.move(terrain!.x+1,terrain!.y);
  await page.mouse.up();
  await waitForNoPulse(initial);
  await page.mouse.click(terrain!.x,terrain!.y);
  await expect.poll(async()=> (await snapshot()).sonar.sentAt,{timeout:3_000,intervals:[40]}).toBeGreaterThan(initial);
  const terrainPulse=await snapshot();
  const ring=terrainPulse.sonar.activePulses[0];
  // Survey telemetry is sampled at 10 Hz; the release ray uses the current
  // camera, which can still be settling after the preceding drag.
  expect(Math.hypot(ring.x-terrain!.point[0], ring.z-terrain!.point[2])).toBeLessThan(.15);
  expect(Math.hypot(ring.x-terrainPulse.position[0], ring.z-terrainPulse.position[2])).toBeGreaterThan(2);
  // The normal Q cooldown also applies immediately after a terrain tap.
  const clickSentAt=terrainPulse.sonar.sentAt;
  await page.keyboard.press("q");
  await page.waitForTimeout(250);
  expect((await snapshot()).sonar.sentAt).toBe(clickSentAt);

  // Q remains player-centred and keeps its existing input contract.
  await expect.poll(async()=> (await snapshot()).sonar.activePulses.length,{timeout:4_000,intervals:[50]}).toBe(0);
  const beforeQ=await snapshot();
  await page.keyboard.press("q");
  await expect.poll(async()=> (await snapshot()).sonar.sentAt,{timeout:3_000,intervals:[40]}).toBeGreaterThan(beforeQ.sonar.sentAt);
  const qPulse=await snapshot();
  expect(qPulse.sonar.activePulses[0].x).toBeCloseTo(qPulse.position[0],2);
  expect(qPulse.sonar.activePulses[0].z).toBeCloseTo(qPulse.position[2],2);
});
