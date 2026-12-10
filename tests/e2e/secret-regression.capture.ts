import {expect, type Page} from "@playwright/test";
import {mkdirSync} from "node:fs";
import {enterOfficialWorld} from "./world-entry";

type FormalWindow = {__world?: {
  stage: {diagnostics: {audio: string; audioVoices: number; secretReveal: number; secretUniform: number; secretRotation?: number; secretTurnShown?: boolean}; graphicsError(): number};
}};

/** Boundary presets for the later real-browser run; do not run implicitly. */
export const SECRET_VIEWPORTS = [
  {name:"portrait-390", width:390, height:844},
  {name:"desktop-1440", width:1440, height:900},
] as const;

/**
 * Opt-in capture helper for the meridian-turn secret. It deliberately returns
 * canvas pixel evidence and diagnostics; a status message alone is not a pass.
 * Invoke from a one-off Playwright harness when the GPU queue is available.
 */
export async function captureSecretRegression(page: Page, outputDir: string, viewport = {width:1440,height:900}) {
  mkdirSync(outputDir,{recursive:true});
  await page.setViewportSize(viewport);
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{if(message.type()==="error")errors.push(message.text());});
  const world=await enterOfficialWorld(page,"/zh?debug=1&replay=1&review=1&reviewFocus=meridian");
  const dial=page.locator("dialog.meridian-overlay[open]");
  const surface=dial.locator(".dial-surface");
  const canvas=world.locator("canvas").first();
  const box=await surface.boundingBox();
  expect(box).not.toBeNull();
  const cx=box!.x+box!.width/2, cy=box!.y+box!.height/2;
  await page.waitForTimeout(2_700);
  await canvas.screenshot({path:`${outputDir}/turn-before.png`});
  await page.mouse.move(cx+box!.width*.42,cy);
  await page.mouse.down();
  // Over-rotate to 396 degrees so floating-point accumulation cannot stop
  // just below the once-only 2*pi threshold.
  for(let i=0;i<=396;i++) {
    const a=i/396*Math.PI*2*1.1;
    await page.mouse.move(cx+Math.cos(a)*box!.width*.42,cy-Math.sin(a)*box!.height*.42);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await page.waitForTimeout(180);
  await canvas.screenshot({path:`${outputDir}/turn-visible.png`});
  const turnDiag=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics);
  expect(turnDiag?.secretReveal ?? 0).toBeGreaterThan(.5);
  expect(turnDiag?.secretUniform ?? 0).toBeGreaterThan(.5);
  await page.waitForTimeout(6_400);
  await canvas.screenshot({path:`${outputDir}/turn-faded.png`});
  const fadedDiag=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics);
  expect(fadedDiag?.secretReveal ?? 1).toBeLessThan(.1);
  expect(fadedDiag?.secretUniform ?? 1).toBeLessThan(.1);
  await page.keyboard.press("Escape");
  await page.getByTestId("meridian-instrument").click();
  const reopened=page.locator("dialog.meridian-overlay[open] .dial-surface");
  const rb=await reopened.boundingBox();
  expect(rb).not.toBeNull();
  const rcx=rb!.x+rb!.width/2, rcy=rb!.y+rb!.height/2;
  await page.mouse.move(rcx+rb!.width*.42,rcy);
  await page.mouse.down();
  for(let i=0;i<=396;i++) {
    const a=i/396*Math.PI*2*1.1;
    await page.mouse.move(rcx+Math.cos(a)*rb!.width*.42,rcy-Math.sin(a)*rb!.height*.42);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await page.waitForTimeout(180);
  await canvas.screenshot({path:`${outputDir}/turn-reopen.png`});
  const reopenDiag=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics);
  expect(reopenDiag?.secretReveal ?? 1).toBeLessThan(.1);
  expect(reopenDiag?.secretUniform ?? 1).toBeLessThan(.1);

  const audio=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.diagnostics);
  const graphicsError=await page.evaluate(()=>(window as unknown as FormalWindow).__world?.stage.graphicsError());
  expect(graphicsError).toBe(0);
  expect(errors).toEqual([]);
  return {viewport,canvasRect:await canvas.boundingBox(),turnDiag,fadedDiag,reopenDiag,audio,errors,graphicsError};
}
