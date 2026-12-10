import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as THREE from 'three';

import {createPrologue} from '../../world/adventure/prologue';
import {WALK_CAMERA} from '../../world/adventure/camera-config';
import {buildWordmarkBuffers, type WordmarkBuffers} from '../../world/adventure/wordmark';
import {prologueParticleCount, SURFACE_LIGHT_CHANNELS} from '../../world/adventure/formation';

const flush=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
const host=()=>({clientHeight:720,dataset:{}} as unknown as HTMLElement);

const emptyFormation=(count:number)=>({
  positions:new Float32Array(count*3),
  surfaceLight:new Uint8Array(count * SURFACE_LIGHT_CHANNELS),
});

function setup(mobile = true){
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(52,1,.1,1000);
  const phases:string[]=[]; const cues:string[]=[]; const reveals:number[]=[]; const bursts:number[]=[];
  const sky:Array<[number,number]>=[];
  const controller=createPrologue({
    scene,camera,host:host(),mobile,formationTargets:emptyFormation,
    onPhase:(phase)=>phases.push(phase),
    onComplete:()=>phases.push('complete'),
    onReveal:(amount)=>reveals.push(amount),
    onSky:(amount,travel)=>sky.push([amount,travel]),
    playCue:(cue)=>cues.push(cue),
    onShortBurst:(count)=>bursts.push(count),
  });
  return {scene,camera,controller,phases,cues,reveals,bursts,sky};
}

function setupWithWorldGate(worldReady: () => boolean) {
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(52,1,.1,1000);
  const phases:string[]=[]; const cues:string[]=[]; const names:number[]=[];
  const controller=createPrologue({
    scene,camera,host:host(),mobile:true,formationTargets:emptyFormation,
    onPhase:(phase)=>phases.push(phase), onComplete:()=>phases.push('complete'),
    onReveal:()=>{}, playCue:(cue)=>cues.push(cue), canRevealLand:worldReady,
    onNameReady:()=>names.push(1),
  });
  return {controller,phases,cues,names};
}

describe('prologue controller lifecycle',()=>{
  beforeEach(()=>{
    vi.stubGlobal('document',{fonts:{load:()=>Promise.resolve(),ready:Promise.resolve()}});
  });
  afterEach(()=>vi.unstubAllGlobals());

  it('keeps a late wordmark hidden and adopts its buffers on replay', async () => {
    const scene = new THREE.Scene();
    const ready = vi.fn();
    let deliver!: (value: WordmarkBuffers) => void;
    const wordmark = new Promise<WordmarkBuffers>(resolve => { deliver = resolve; });
    const controller = createPrologue({
      scene, camera: new THREE.PerspectiveCamera(), host: host(), mobile: true, wordmark,
      onNameReady: ready, onPhase: () => {}, onComplete: () => {}, onReveal: () => {}, playCue: () => {},
    });
    controller.previewLoading();
    controller.hide();
    const prepared = buildWordmarkBuffers(prologueParticleCount(true), false);
    deliver(prepared);
    await flush();
    expect(controller.active()).toBe(false);
    expect(ready).not.toHaveBeenCalled();

    controller.start();
    await flush();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points;
    expect(field.geometry.getAttribute('position').array).toBe(prepared.names);
    expect(field.geometry.getAttribute('aName')).toBe(field.geometry.getAttribute('position'));
    expect(field.geometry.getAttribute('aSeed').array).toBe(prepared.seeds);
    expect(controller.active()).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('starts the entry light and chime on the same frame while the name is already playable', async () => {
    const {scene, controller, phases, cues} = setup();
    let audioRunning = false;
    controller.start(() => audioRunning);
    await flush();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    controller.update(.016, .016);
    expect(field.visible).toBe(true);
    expect(field.material.uniforms.uEntry.value).toBe(1);
    controller.beginCharge(0, 0);
    controller.update(.016, .032);
    expect(phases).toContain('charging');
    expect(cues).not.toContain('wake');

    audioRunning = true;
    controller.update(.016, .048);
    expect(field.material.uniforms.uEntry.value).toBeLessThan(.03);
    expect(cues.filter(cue => cue === 'wake')).toHaveLength(1);
    controller.update(.016, .064);
    expect(cues.filter(cue => cue === 'wake')).toHaveLength(1);
    controller.dispose();
  });

  it('starts the light once the wait for audio expires and ignores a late connection', async () => {
    const {scene, controller, cues} = setup();
    let audioRunning = false;
    controller.start(() => audioRunning);
    await flush();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    controller.update(.016, .016);
    for (let frame = 1; frame <= 10; frame++) controller.update(.049, .016 + .049 * frame);
    expect(field.material.uniforms.uEntry.value).toBe(1);
    controller.update(.016, .522);
    expect(field.material.uniforms.uEntry.value).toBeLessThan(.03);
    audioRunning = true;
    controller.update(.016, .538);
    expect(cues).not.toContain('wake');
    controller.dispose();
  });

  it('returns to idle after a short press and records one short burst',async()=>{
    const {controller,phases,cues,bursts}=setup();
    controller.start(); await flush();
    controller.beginCharge(0,0); controller.update(.5,0); controller.endCharge();
    expect(phases).toContain('charging');
    expect(phases.at(-1)).toBe('idle');
    expect(phases).not.toContain('transit');
    expect(bursts).toEqual([1]);
    expect(cues).toContain('cancel');
    expect(cues).toContain('short-burst');
    controller.dispose();
  });

  it('eases the desktop dial home on a short release and settles before a full release', async () => {
    const {scene, controller} = setup(false);
    controller.start();
    await flush();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const dial = field.material.uniforms.uCompass;
    const advance = (frames: number) => {
      for (let frame = 0; frame < frames; frame++) controller.update(1 / 60, frame / 60);
    };
    controller.beginCharge(.3, 0);
    advance(32);
    expect(dial.value).toBeGreaterThan(.9);
    controller.endCharge();
    advance(1);
    expect(dial.value).toBeGreaterThan(.4);
    advance(45);
    expect(dial.value).toBe(0);
    controller.beginCharge(0, 0);
    advance(95);
    expect(dial.value).toBe(0);
    controller.endCharge();
    expect(field.material.uniforms.uMode.value).toBe(1);
    controller.dispose();
  });

  it('enters transit only after a full 1.5 second charge is released',async()=>{
    const {controller,phases,cues}=setup();
    controller.start(); await flush();
    controller.beginCharge(0,0);
    for(let i=0;i<31;i++)controller.update(.05,i*.05);
    expect(phases.at(-1)).toBe('charged');
    expect(phases).not.toContain('transit');
    controller.endCharge();
    expect(phases.at(-1)).toBe('transit');
    expect(cues).toContain('release');
    controller.dispose();
  });

  it('publishes one eased release carry uniform and clears it after the handoff', async () => {
    const {scene,controller}=setup(false);
    controller.start(); await flush();
    const field=scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry,THREE.ShaderMaterial>;
    const carry=field.material.uniforms.uReleaseCarry;
    controller.beginCharge(0,0);
    for(let i=0;i<31;i++)controller.update(.05,i*.05);
    controller.endCharge();
    expect(carry.value).toBe(1);
    controller.update(.001,1.55);
    controller.update(.01,1.551);
    expect(carry.value).toBeLessThan(1);
    expect(carry.value).toBeGreaterThan(0);
    for(let i=0;i<100;i++)controller.update(.01,1.56+i*.01);
    expect(carry.value).toBe(0);
    controller.dispose();
  });

  it('carries the last charged sky into the first flight frame before revealing the stars', async () => {
    const {controller, sky} = setup(false);
    controller.start();
    await flush();
    controller.beginCharge(0, 0);
    for (let frame = 0; frame < 30; frame++) controller.update(.05, frame * .05);
    controller.update(.02, 1.5);
    const chargedSky = sky.at(-1)![0];
    controller.endCharge();
    controller.update(0, 1.52);
    expect(sky.at(-1)).toEqual([chargedSky, 0]);
    for (let frame = 0; frame < 45; frame++) controller.update(.05, 1.57 + frame * .05);
    expect(sky.at(-1)![0]).toBeCloseTo(1);
    controller.dispose();
  });

  it('plays one ridge cue when a natural transit crosses the recognizable mountain beat',async()=>{
    const {controller,cues}=setup();
    controller.start(); await flush();
    controller.beginCharge(0,0);
    for(let i=0;i<31;i++)controller.update(.05,i*.05);
    controller.endCharge();
    for(let i=0;i<114;i++)controller.update(.05,2+i*.05);
    expect(cues.filter(cue=>cue==='ridge')).toHaveLength(1);
    controller.dispose();
  });

  it('replays the ridge and arch in order on each natural run and stays silent on skip',async()=>{
    const {controller,cues}=setup();
    const naturalRun=()=>{
      controller.beginCharge(0,0);
      for(let i=0;i<31;i++)controller.update(.05,i*.05);
      controller.endCharge();
      for(let i=0;i<160;i++)controller.update(.05,2+i*.05);
    };
    controller.start(); await flush(); naturalRun();
    expect(cues.filter(cue=>cue==='ridge'||cue==='arch')).toEqual(['ridge','arch']);
    controller.start(); await flush(); naturalRun();
    expect(cues.filter(cue=>cue==='ridge'||cue==='arch')).toEqual(['ridge','arch','ridge','arch']);
    controller.start(); await flush();
    controller.beginCharge(0,0);
    for(let i=0;i<31;i++)controller.update(.05,i*.05);
    controller.endCharge(); controller.skip();
    expect(cues.filter(cue=>cue==='ridge'||cue==='arch')).toEqual(['ridge','arch','ridge','arch']);
    controller.dispose();
  });

  it('matches the painted title on its first interactive draw and still accepts an early hold',async()=>{
    const {scene,controller,phases}=setup();
    controller.previewLoading(); await flush();
    const {uniforms}=(scene.children[0] as THREE.Points<THREE.BufferGeometry,THREE.ShaderMaterial>).material;
    for(let i=0;i<12;i++)controller.update(.05,i*.05);
    const before=uniforms.uFormation.value;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    controller.start(); await flush();
    expect(uniforms.uFormation.value).toBe(1);
    controller.beginCharge(0,0);
    for(let i=0;i<32;i++)controller.update(.05,1+i*.05);
    expect(uniforms.uFormation.value).toBe(1);
    expect(phases.at(-1)).toBe('charged');
    controller.dispose();
  });

  it('does not resurrect particles when skipped before the font promise resolves',async()=>{
    let resolveFont!:()=>void;
    const fontReady=new Promise<void>(resolve=>{resolveFont=resolve;});
    vi.stubGlobal('document',{fonts:{load:()=>fontReady,ready:fontReady}});
    const {scene,controller,phases}=setup();
    controller.start();
    const particles=scene.children[0] as THREE.Points;
    expect(particles.visible).toBe(false);
    controller.skip();
    expect(phases.at(-1)).toBe('complete');
    resolveFont(); await flush();
    expect(particles.visible).toBe(false);
    controller.dispose();
  });

  it('flies continuously from the charged lens into the near arm and hands off the walking camera',async()=>{
    const {controller,camera,sky}=setup();
    controller.start(); await flush();
    controller.beginCharge(.2,-.1);
    for(let i=0;i<36;i++)controller.update(.05,i*.05);
    const heldEye=camera.position.clone(), heldFov=camera.fov;
    controller.endCharge();
    controller.update(.001,1.801);
    expect(camera.position.distanceTo(heldEye)).toBeLessThan(.001);
    expect(camera.fov).toBeCloseTo(heldFov,3);
    for(let i=0;i<72;i++)controller.update(.05,2+i*.05);
    expect(camera.position.z).toBeLessThan(54);
    expect(camera.fov).toBeGreaterThan(56);
    expect(sky.at(-1)![0]).toBeCloseTo(1);
    for(let i=0;i<175;i++)controller.update(.05,6+i*.05);
    expect(sky.at(-1)).toEqual([0,1]);
    const landedEye=camera.position.clone(),landedRotation=camera.quaternion.clone();
    controller.start(); await flush(); controller.skip();
    expect(camera.position.distanceTo(landedEye)).toBeLessThan(.0001);
    expect(camera.quaternion.angleTo(landedRotation)).toBeLessThan(.0001);
    expect(camera.fov).toBe(WALK_CAMERA.fov);
    controller.dispose();
  });

  it('hands the optical light back to inspection when desktop flight is skipped', async () => {
    const lights: number[] = [];
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(52, 1.6, .1, 1000);
    const controller = createPrologue({
      scene, camera, host: host(), mobile: false,
      formationTargets: emptyFormation,
      onPhase: () => {}, onReveal: () => {}, onComplete: () => {}, playCue: () => {},
      onTrailLight: (point, intensity) => lights.push(point ? intensity : 0),
    });
    controller.start();
    await flush();
    controller.beginCharge(0, 0);
    for (let i = 0; i < 31; i++) controller.update(.05, i * .05);
    controller.endCharge();
    const particles = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    for (let i = 0; i < 240 && particles.material.uniforms.uProgress.value < .86; i++) {
      controller.update(.05, 2 + i * .05);
    }
    expect(lights.at(-1)).toBeGreaterThan(1);
    controller.skip();
    expect(lights.at(-1)).toBe(0);
    expect(particles.material.uniforms.uArrivalHead.value).toBe(-1);
    controller.dispose();
  });

  it('shortens the desktop flight while preserving the release clock and landing cues', async () => {
    const {scene, controller, cues, phases} = setup(false);
    controller.start();
    await flush();
    controller.beginCharge(.2, -.1);
    const step = 1 / 60;
    for (let frame = 0; frame < 100; frame++) controller.update(step, frame * step);
    controller.endCharge();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const uniforms = field.material.uniforms;
    const advance = (first: number, last: number) => {
      for (let frame = first; frame < last; frame++) controller.update(step, (100 + frame) * step);
    };

    advance(0, 72);
    expect(uniforms.uReleaseSeconds.value).toBeCloseTo(1.2, 5);
    expect(cues).not.toContain('ridge');
    advance(72, 480);
    expect(cues.slice(-3)).toEqual(['release', 'ridge', 'arch']);
    expect(phases.at(-1)).toBe('transit');
    advance(480, 570);
    expect(cues.slice(-4)).toEqual(['release', 'ridge', 'arch', 'land']);
    expect(phases.at(-1)).toBe('complete');
    controller.dispose();
  });

  it('launches once before a late terrain delivery and carries the same stars to land', async () => {
    const scene = new THREE.Scene();
    const cues: string[] = [];
    const complete = vi.fn();
    const controller = createPrologue({
      scene, camera: new THREE.PerspectiveCamera(), host: host(), mobile: false,
      onPhase: () => {}, onReveal: () => {}, onComplete: complete, playCue: cue => cues.push(cue),
    });
    let elapsed = 0;
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) { elapsed += 1 / 60; controller.update(1 / 60, elapsed); }
    };
    controller.start();
    await flush();
    const stars = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(stars.geometry.hasAttribute('aTerrain')).toBe(false);
    expect(stars.material.defaultAttributeValues).toMatchObject({aTerrain:[0,0,0]});
    const capacity=stars.geometry.getAttribute('position').count;
    const uniforms = stars.material.uniforms;
    controller.beginCharge(0, 0);
    advance(95);
    controller.endCharge();
    advance(300);
    const before = uniforms.uProgress.value;
    expect(before).toBeGreaterThan(.12);
    expect(before).toBeLessThanOrEqual(.20);
    expect(uniforms.uUnmappedFlight.value).toBe(1);
    const target = new Float32Array(capacity * 3);
    target[1] = 42;
    const surfaceLight = new Uint8Array(capacity * SURFACE_LIGHT_CHANNELS);
    surfaceLight.set([217,83]);
    controller.attachFormation({positions:target,surfaceLight});
    const light = stars.geometry.getAttribute('aSurfaceLight');
    expect(light.normalized).toBe(true);
    expect(light.getX(0)).toBeCloseTo(217/255);
    expect(light.getY(0)).toBeCloseTo(83/255);
    const attribute = stars.geometry.getAttribute('aTerrain') as THREE.BufferAttribute;
    expect(scene.getObjectByName('ExpeditionParticleField')).toBe(stars);
    expect(attribute.array).toBe(target);
    expect(attribute.array[1]).toBe(42);
    expect(uniforms.uUnmappedFlight.value).toBe(1);
    expect(uniforms.uProgress.value).toBe(before);
    advance(40);
    expect(uniforms.uProgress.value).toBeGreaterThan(.20);
    advance(800);
    expect(cues.filter(cue => cue === 'release')).toHaveLength(1);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith(true);
    controller.start();
    await flush();
    controller.beginCharge(0, 0);
    advance(95);
    controller.endCharge();
    expect(uniforms.uUnmappedFlight.value).toBe(0);
    controller.skip();
    expect(complete).toHaveBeenNthCalledWith(2, false);
    controller.dispose();
  });

  it('cancels a held charge without entering transit',async()=>{
    const {controller,phases,bursts}=setup();
    controller.start(); await flush();
    controller.beginCharge(0,0); controller.update(.5,0); controller.cancelCharge();
    expect(phases.at(-1)).toBe('idle');
    expect(phases).not.toContain('transit');
    expect(bursts).toEqual([]);
    controller.update(.05,.55);
    expect(phases.at(-1)).toBe('idle');
    controller.dispose();
  });

  it('removes particles and becomes inactive on dispose',async()=>{
    const {scene,controller}=setup();
    controller.start(); await flush();
    expect(scene.children).toHaveLength(1);
    expect(controller.active()).toBe(true);
    controller.dispose();
    expect(scene.children).toHaveLength(0);
    expect(controller.active()).toBe(false);
  });

  it('holds the desktop drag pose through departure and clears it on replay', async () => {
    const {scene, controller} = setup(false);
    controller.start();
    await flush();
    const field = scene.getObjectByName('ExpeditionParticleField') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const uniforms = field.material.uniforms;
    controller.movePointer(-.4, 0);
    controller.movePointer(-.2, 0);
    controller.update(.016, .016);
    expect(uniforms.uDragEnergy.value).toBeGreaterThan(0);

    controller.beginCharge(-.2, 0);
    for (let frame = 0; frame < 100; frame++) controller.update(.016, .032 + frame * .016);
    controller.movePointer(.24, .1);
    controller.update(.016, 1.632);
    const cursor = uniforms.uPointer.value.clone();
    const velocity = uniforms.uDragVelocity.value.clone();
    const drag = uniforms.uDragEnergy.value;
    expect(cursor.x).toBeGreaterThan(-.2);
    expect(cursor.x).toBeLessThan(.24);
    expect(drag).toBeGreaterThan(0);
    controller.endCharge();
    for (let frame = 0; frame < 20; frame++) controller.update(.016, 1.648 + frame * .016);
    expect(uniforms.uProgress.value).toBeGreaterThan(0);
    expect(uniforms.uPointer.value).toEqual(cursor);
    expect(uniforms.uDragVelocity.value).toEqual(velocity);
    expect(uniforms.uDragEnergy.value).toBe(drag);
    controller.start();
    expect(uniforms.uDragEnergy.value).toBe(0);
    expect(uniforms.uPointer.value.length()).toBe(0);
    controller.dispose();
  });

  it('reuses the same Points while loading gathers and start becomes interactive',async()=>{
    const {scene,controller,phases}=setup();
    controller.previewLoading();
    const particles=scene.children[0];
    controller.setLoading(.2);controller.update(.05,0);
    controller.setLoading(.8);controller.update(.05,.05);
    controller.setLoading(.4);controller.update(.05,.1);
    expect(phases).toContain('loading');
    controller.start(); await flush();
    expect(scene.children[0]).toBe(particles);
    expect(scene.children).toHaveLength(1);
    controller.dispose();
  });

  it('reuses the same particle identity for the anchored finale and progresses it',async()=>{
    const {scene,controller,phases}=setup();
    controller.start(); await flush();
    const particles=scene.children[0];
    controller.beginFinale(new THREE.Vector3(0,14.5,-40));
    for(let i=0;i<120;i++)controller.update(.05,i*.05);
    expect(scene.children[0]).toBe(particles);
    expect(scene.children).toHaveLength(1);
    expect(phases).toContain('finale');
    controller.hide();
    expect(controller.active()).toBe(false);
    controller.dispose();
  });

  it('cancels a pending loading reveal when hidden before fonts resolve',async()=>{
    let resolveFont!:()=>void;
    const fontReady=new Promise<void>(resolve=>{resolveFont=resolve;});
    vi.stubGlobal('document',{fonts:{load:()=>fontReady,ready:fontReady}});
    const {scene,controller}=setup();
    controller.previewLoading();
    const particles=scene.children[0] as THREE.Points;
    expect(particles.visible).toBe(false);
    controller.hide();
    resolveFont(); await flush();
    expect(particles.visible).toBe(false);
    expect(controller.active()).toBe(false);
    controller.dispose();
  });

  it('keeps a natural release in the star field until delayed world readiness, then completes once',async()=>{
    let worldReady=false;
    const {controller,cues,names,phases}=setupWithWorldGate(()=>worldReady);
    controller.previewLoading(); await flush();
    expect(names).toEqual([1]);
    controller.start(); await flush();
    controller.beginCharge(0,0);
    for(let i=0;i<31;i++)controller.update(.05,i*.05);
    controller.endCharge();
    for(let i=0;i<260;i++)controller.update(.05,2+i*.05);
    expect(cues.filter(cue=>cue==='ridge')).toHaveLength(0);
    expect(phases).not.toContain('complete');
    worldReady=true;
    for(let i=0;i<260;i++)controller.update(.05,15+i*.05);
    expect(cues.filter(cue=>cue==='ridge')).toHaveLength(1);
    expect(cues.filter(cue=>cue==='release')).toHaveLength(1);
    expect(phases.filter(phase=>phase==='complete')).toHaveLength(1);
    controller.dispose();
  });

  it('rejects skip before world readiness and accepts it after the gate opens',async()=>{
    let worldReady=false;
    const {controller,phases}=setupWithWorldGate(()=>worldReady);
    controller.start(); await flush();
    controller.skip();
    expect(phases).not.toContain('complete');
    worldReady=true;
    controller.skip();
    expect(phases.filter(phase=>phase==='complete')).toHaveLength(1);
    controller.dispose();
  });

  it('does not call the name-ready callback after disposal',async()=>{
    let resolveFont!:()=>void;
    const fontReady=new Promise<void>(resolve=>{resolveFont=resolve;});
    vi.stubGlobal('document',{fonts:{load:()=>fontReady,ready:fontReady}});
    const {controller,names}=setupWithWorldGate(()=>true);
    controller.previewLoading();
    controller.dispose();
    resolveFont(); await flush();
    expect(names).toEqual([]);
  });
});
