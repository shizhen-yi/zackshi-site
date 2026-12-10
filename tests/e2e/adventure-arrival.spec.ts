import {expect, test} from '@playwright/test';
import type {Scene, Mesh, Points, ShaderMaterial} from 'three';
import {waitForMetalOpening} from "./world-entry";

test('the arriving explorer and pack occlude the path before control returns', async ({page}) => {
  await page.addInitScript(() => {
    // Observe the actual game scene, including its asynchronously attached gear.
    const scenes: Scene[] = [];
    const observer = new EventTarget();
    Object.defineProperty(window, '__THREE_DEVTOOLS__', {value: observer});
    observer.addEventListener('observe', event => {
      const scene = (event as CustomEvent).detail as Scene;
      if (scene.isScene) scenes.push(scene);
    });
    const sample = () => {
      const scene = scenes.find(s => s.getObjectByName('ExpeditionParticleField'));
      const particles = scene?.getObjectByName('ExpeditionParticleField') as Points | undefined;
      const uniforms = (particles?.material as ShaderMaterial | undefined)?.uniforms;
      if (uniforms?.uMode.value === 1 && uniforms.uProgress.value >= .85 && uniforms.uProgress.value <= .87) {
        const player = scene?.children.find(object => object.userData.dynamicShadow);
        const pack = player?.getObjectByName('ExpeditionGear');
        let materials = 0, solid = true;
        player?.traverse(object => {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            materials++;
            solid &&= material.opacity === 1 && material.depthWrite;
          }
        });
        document.documentElement.dataset.arrivalOcclusion = (player?.visible && pack?.visible && materials > 0 && solid) ? 'solid' : 'translucent';
        return;
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.goto('/zh?replay=1', {waitUntil:'domcontentloaded'});
  await waitForMetalOpening(page);
  await page.keyboard.down('Space');
  try {
    await expect(page.locator('.adv-gravity')).toHaveAttribute('data-phase','charged', {timeout:15_000});
  } finally { await page.keyboard.up('Space'); }
  await expect(page.locator('html')).toHaveAttribute('data-arrival-occlusion','solid', {timeout:50_000});
  await expect(page.locator('.adv-hud__mission')).toBeVisible();
  const call = page.locator('.adv-storyline--signal');
  await expect(call).toBeVisible();
  await expect(call).toHaveAttribute('data-state','waiting');
  await expect(call).toHaveAttribute('role','status');
  await expect(call).toContainText('回我一声');
  await expect(call).toContainText('按 Q 发出信号');
});

test('returning to a hidden tab resumes the in-flight metal blast', async ({page}, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('zackshi.muted', '1');
    const sceneEvents = new EventTarget();
    const scenes: Scene[] = [];
    let hidden = false;
    let pausedAge: number | undefined;
    Object.defineProperty(window, '__THREE_DEVTOOLS__', {value: sceneEvents});
    Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden});

    const setHidden = (value: boolean) => {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    document.addEventListener('test-resume-impact', () => setHidden(false));
    sceneEvents.addEventListener('observe', event => {
      const candidate = (event as CustomEvent).detail as Scene;
      if (candidate.isScene) scenes.push(candidate);
    });
    const sample = () => {
      const scene = scenes.find(candidate => candidate.getObjectByName('ExpeditionParticleField'));
      const particles = scene?.getObjectByName('ExpeditionParticleField') as Points | undefined;
      const uniforms = (particles?.material as ShaderMaterial | undefined)?.uniforms;
      const age = uniforms?.uMetalBlast.value.x as number | undefined;
      if (uniforms?.uMode.value === 1 && age !== undefined) {
        if (pausedAge === undefined && age >= .11 && age < .45) {
          pausedAge = age;
          document.documentElement.dataset.pausedImpact = String(age);
          setHidden(true);
        } else if (pausedAge !== undefined && !hidden && age !== pausedAge) {
          document.documentElement.dataset.resumedImpact = String(age);
          return;
        }
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.goto('/zh?replay=1', {waitUntil:'domcontentloaded'});
  await waitForMetalOpening(page);
  await page.keyboard.down('Space');
  try {
    await expect(page.locator('.adv-gravity')).toHaveAttribute('data-phase', 'charged', {timeout: 15_000});
  } finally { await page.keyboard.up('Space'); }

  // Inject visibility because headless Chrome may keep both tabs visible.
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-paused-impact', /\d/, {timeout: 10_000});
  const before = Number(await html.getAttribute('data-paused-impact'));
  await page.waitForTimeout(1250);
  await page.evaluate(() => document.dispatchEvent(new Event('test-resume-impact')));
  await expect(html).toHaveAttribute('data-resumed-impact', /\d/);
  const after = Number(await html.getAttribute('data-resumed-impact'));
  await testInfo.attach('impact-resume', {
    body: JSON.stringify({before, after, hiddenForMs: 1250}),
    contentType: 'application/json',
  });
  expect(after).toBeGreaterThan(before);
  expect(after - before).toBeLessThan(.13);
  await expect(page.locator('.adv-hud__mission')).toBeVisible({timeout: 30_000});
});
