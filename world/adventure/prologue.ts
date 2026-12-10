import {ARRIVAL_TRAIL_SAMPLES,writeArrivalTrail} from './arrival-trail';
import {openingSummit, prologueParticleCount, STAR_FLIGHT_EYE, SURFACE_LIGHT_CHANNELS, type FormationTargets} from './formation';
export {openingSummit} from './formation';
import * as THREE from 'three';
import {PROLOGUE_SKY_LAYER} from './ridge-handoff-pass';
import {buildWordmarkBuffers, type WordmarkBuffers} from './wordmark';
import {ARRIVAL_SPRING,SPAWN,terrainHeight} from './terrain';
import {ARCH_INLAY, ARCH_PLACEMENTS, architecturalBaseY} from './architectural-layout';
import {PROLOGUE_FRAGMENT, PROLOGUE_VERTEX, UNLIT_PROLOGUE_FRAGMENT, UNLIT_PROLOGUE_VERTEX} from './prologue-shaders';
import {WALK_CAMERA,PROLOGUE_FOV,setWalkEye,setWalkAim} from './camera-config';
import {prologueParticleBudget,type QualityMode} from './quality';
import {createNameGravity} from './name-gravity';
import {createMetalOpening, type MetalRelease} from './metal-opening';
import {INTRO_TIMING, INTRO_TRANSIT, RELEASE_TIMING, introGripStrength, introTransitPace, releaseFlightTime, type IntroCue} from './intro-timeline';

export const PROLOGUE_PHASES = ['loading', 'idle', 'charging', 'charged', 'transit', 'finale', 'land'] as const;
export type ProloguePhase = typeof PROLOGUE_PHASES[number];
export type PrologueCue = 'wake' | 'charge' | 'charged' | 'short-burst' | 'release' | 'ridge' | 'arch' | 'land' | 'cancel';
const PROLOGUE_TIMELINE_SECONDS = INTRO_TRANSIT.duration;
export const PROLOGUE_RIDGE_BEAT = INTRO_TRANSIT.ridge;
// Halfway along the crown, where the landing grains meet the keystone.
const ARCH_KEYSTONE_BEAT = INTRO_TRANSIT.arch;

export interface PrologueOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer?: THREE.WebGLRenderer;
  host: HTMLElement;
  effectPixelRatio?: () => number;
  onPhase: (phase: ProloguePhase, charge: number) => void;
  onComplete: (landed: boolean) => void;
  /** Fires once when the current title preview has its particle attributes. */
  onNameReady?: () => void;
  onNameError?: () => void;
  onIntroCue?: (event: IntroCue) => void;
  openingAudioPending?: () => boolean;
  onIntroFlyby?: (pan: number) => void;
  onIntroShimmer?: (pan:number) => void;
  onIntroFlight?: (progress:number,speed:number) => void;
  onIntroCharge?: (charge: number, movement: number, pan: number) => void;
  onIntroEnd?: (landed:boolean) => void;
  lowOpening?: boolean;
  dawnGrainFastPath?: boolean;
  unlitParticleProgram?: boolean;
  /** Terrain/avatar/shadow readiness; false keeps transit in the star field. */
  canRevealLand?: () => boolean;
  /** 0 while the name is isolated; 1 once the terrain destination is fully revealed. */
  onReveal: (amount: number, travel?: number) => void;
  onSky?: (intensity: number, travel: number) => void;
  playCue: (kind: PrologueCue) => void;
  onGrainMotion?: (heldSeconds: number, pointerX: number, dragEnergy: number, charge: number) => void;
  onShortBurst?: (count: number) => void;
  discoveries?: ReadonlySet<string>;
  onTrailLight?: (point: THREE.Vector3 | undefined, intensity: number) => void;
  mobile: boolean;
  wordmark?: Promise<WordmarkBuffers | undefined>;
  openingTypeface?: Promise<ArrayBuffer>;
  /** Optional at first paint. The landscape worker can attach its exact samples later. */
  formationTargets?: (count:number) => FormationTargets;
}

export interface PrologueController {
  readonly particles: THREE.Points;
  previewLoading(): void;
  setLoading(progress: number): void;
  start(isAudioRunning?: () => boolean, preview?: boolean): void;
  previewStrike(letter: number): void;
  beginCharge(xNdc: number, yNdc: number, input?: 'pointer'|'key'): void;
  movePointer(xNdc: number, yNdc: number, allowSweep?:boolean): void;
  leavePointer(): void;
  endCharge(input?: 'pointer'|'key'): void;
  cancelCharge(): void;
  setReleasePaused(paused: boolean): void;
  skip(): void;
  beginFinale(anchor: THREE.Vector3): void;
  setFinaleScale(scale: number): void;
  hide(): void;
  setParticleBudget(scale: number, mode: QualityMode): void;
  setArrivalRaster(scale: number): void;
  /** Replace provisional landing samples without replacing the Points draw. */
  attachFormation(targets: FormationTargets): void;
  update(dt: number, time: number): void;
  renderOpening(): boolean;
  impactAge(): number | undefined;
  active(): boolean;
  dispose(): void;
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = (value: number) => value * value * (3 - 2 * value);
const ease = (value: number) => { const t = clamp(value); return t * t * t * (t * (t * 6 - 15) + 10); };
const START_EYE = new THREE.Vector3(0, 2.8, 12.8);
const START_TARGET = new THREE.Vector3(0, .6, 0);
const STAR_EYE = new THREE.Vector3(...STAR_FLIGHT_EYE);
const STAR_TARGET = new THREE.Vector3(0, 30, 0);
const VALLEY_VISTA = new THREE.Vector3(2, 36, -112);

export function prologueChargePhase(charge: number): Exclude<ProloguePhase, 'loading' | 'transit' | 'finale' | 'land'> {
  const value = clamp(charge);
  return value >= 1 ? 'charged' : value > 0 ? 'charging' : 'idle';
}

export function prologueReveal(progress: number): number {
  // Let the world participate while the particle ridges are still descending;
  // waiting for the last tenth made the valley pop in as a tiny final card.
  return smooth(clamp((progress - .66) / .28));
}

export function prologueFallProgress(progress: number, delay: number): number {
  const start = .34 + clamp(delay, 0, .14);
  return ease((progress - start) / Math.max(.001, .78 - start));
}

/** Rise into the star field before settling into the Adventure spawn camera. */
export function prologueCameraArc(progress: number): {rise: number; settle: number} {
  if (progress < .34) return {rise: ease(progress / .28), settle: 0};
  const shoulderApproach = ease((progress - .73) / (1 - .73));
  const descent = ease((progress - .34) / (1 - .34));
  return {rise: 1, settle: descent * .89 + shoulderApproach * .11};
}

/** A shallow pass over the canopy, then a glance at the arrival bank. */
export function rainforestArrivalCamera(progress:number,reducedMotion=false) {
  if(reducedMotion)return {canopy:0,water:0};
  const canopy=ease((progress-.62)/.17)*(1-ease((progress-.82)/.16));
  const water=ease((progress-.76)/.10)*(1-ease((progress-.86)/.12));
  return {canopy,water};
}

/** A short, continuous pull-in at release before the wider starfield opens. */
export function prologueReleaseBeat(progress: number, reducedMotion = false): {pull: number; open: number; filament: number} {
  if (reducedMotion) return {pull: 0, open: 0, filament: 0};
  return {
    pull: ease(progress / .085) * (1 - ease((progress - .085) / .14)),
    open: ease((progress - .035) / .16) * (1 - ease((progress - .21) / .15)),
    filament: ease(progress / .035) * (1 - ease((progress - .105) / .15)),
  };
}

/**
 * Keeps the charged name's optical energy alive for the first release beat.
 * The particle positions and authored transit clock are unchanged; this only
 * crossfades the name palette into the star-field palette instead of dropping
 * it on the first transit render.
 */
export function prologueReleaseLightBlend(progress: number): number {
  return 1 - ease(clamp(progress / .08));
}

export function createPrologue(options: PrologueOptions): PrologueController {
  const {scene, camera, renderer, host, onPhase, onComplete, onNameReady, canRevealLand, onReveal, onSky, playCue, onShortBurst, mobile} = options;
  // Use the Star Chart desktop field density for the same particles that form the land.
  const count = prologueParticleCount(mobile);
  const terrains = options.formationTargets?.(count);
  let formationReady = terrains !== undefined;
  const geometry = new THREE.BufferGeometry();
  const registerTerrain = ({positions, surfaceLight}: FormationTargets) => {
    if (positions.length !== count * 3 || surfaceLight.length !== count * SURFACE_LIGHT_CHANNELS) {
      throw new Error('Formation requires a surface target for every particle');
    }
    geometry.setAttribute('aTerrain', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSurfaceLight', new THREE.BufferAttribute(surfaceLight, SURFACE_LIGHT_CHANNELS, true));
  };
  if (terrains) registerTerrain(terrains);
  // Register the last threads of starlight to the metalwork on the first gate.
  const arch = ARCH_PLACEMENTS[0];
  const archBase = architecturalBaseY(arch, terrainHeight);
  const gateTransform = new THREE.Matrix4().makeRotationY(arch.rotation)
    .scale(new THREE.Vector3(arch.scale, arch.scale, arch.scale))
    .setPosition(arch.x, archBase, arch.z);
  const archFocus = new THREE.Vector3(0, ARCH_INLAY.crownHeight, 0).applyMatrix4(gateTransform);
  const bankFocus = new THREE.Vector3(ARRIVAL_SPRING.x,ARRIVAL_SPRING.level+.75,ARRIVAL_SPRING.z);
  const trail = Array.from({length: ARRIVAL_TRAIL_SAMPLES}, () => new THREE.Vector3());
  const trailLight = new THREE.Vector3();
  const emptyDiscoveries = new Set<string>();
  let traceTrail = false;
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const metal = renderer && typeof window !== 'undefined' ? createMetalOpening(renderer,host,{
    compact:mobile, low:mobile||options.lowOpening===true, reduced:reducedMotion,
    effectPixelRatio:options.effectPixelRatio,
    openingTypeface:options.openingTypeface,
    openingAudioPending:options.openingAudioPending,
    cue:event=>options.onIntroCue?.(event),
    followFlyby:pan=>options.onIntroFlyby?.(pan),
    followShimmer:pan=>options.onIntroShimmer?.(pan),
  }) : undefined;
  let metalRelease: MetalRelease | undefined;
  let releaseStart=-1, releasePausedAt=-1, impactAge=-1;
  let previewTime: number | undefined;
  let lowOpening=mobile||options.lowOpening===true;
  let introAudioActive=false;
  const gravityField = !mobile && !reducedMotion;
  const gravityRenderer = gravityField && renderer?.extensions.has('EXT_color_buffer_float') ? renderer : undefined;
  const restingSky = gravityField ? .046 : .09;
  const chargingSky = gravityField ? .026 : .21;
  const pointer = new THREE.Vector2();
  const gravityCenter = new THREE.Vector2();
  const gravityRay = new THREE.Vector3();
  const particleParameters: THREE.ShaderMaterialParameters = {
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uArrivalTrail: {value: trail}, uArrivalHead: {value: -1}, uCompass: {value: 0},
      uFieldGain: {value: mobile ? 1 : 160 / 512}, uNamePixelRatio: {value: 1}, uArrivalRaster: {value:1},
      uDawnGrainFastPath: {value: options.dawnGrainFastPath !== false},
      uNameDynamics: {value: 0}, uNameLayout: {value: 1}, uNameDisplacement: {value: null}, uNameVelocity: {value: null}, uReleaseSeconds: {value: 0},
      uMetalReleaseCount:{value:0},uMetalPositions:{value:null},uMetalNormals:{value:null},
      uMetalKick:{value:new THREE.Vector3()},
      uMetalBlast:{value:new THREE.Vector3()},uHandoffGain:{value:1},
      uOpeningSummit: {value: terrains?.summit ? new THREE.Vector3(...terrains.summit) : terrains ? openingSummit(terrains.positions) : new THREE.Vector3()}, uGateTransform: {value: gateTransform}, uReleaseAnchor: {value: START_EYE.clone()}, uRelease: {value: 0}, uReleaseCarry: {value: 0}, uUnmappedFlight: {value: 0}, uEntry: {value: 1}, uMode: {value: 0}, uAspect: {value: 1}, uCharge: {value: 0}, uBurst: {value: 0}, uProgress: {value: 0}, uFade: {value: 1},
      uPointer: {value: new THREE.Vector2()}, uContact: {value: pointer}, uGravityCenter: {value: gravityCenter}, uDragVelocity: {value: new THREE.Vector2()}, uDragEnergy:{value:0}, uHoldTime:{value:0}, uTime:{value:0}, uHover:{value:0}, uGravityField:{value:gravityField?1:0}, uHalfHeight: {value: 6.25}, uPointScale: {value: Math.min(30, Math.max(14, host.clientHeight * .025))}, uLoading:{value:0}, uFormation:{value:1}, uFinaleProgress:{value:0}, uFinaleScale:{value:1.4}, uFinaleAnchor:{value:new THREE.Vector3()},
    },
  };
  const material = options.unlitParticleProgram
    ? new THREE.RawShaderMaterial({...particleParameters, glslVersion: THREE.GLSL3,
        vertexShader: UNLIT_PROLOGUE_VERTEX, fragmentShader: UNLIT_PROLOGUE_FRAGMENT})
    : new THREE.ShaderMaterial({...particleParameters,
        vertexShader: PROLOGUE_VERTEX, fragmentShader: PROLOGUE_FRAGMENT});
  // The isolated name and the uncharted starfield read a constant zero
  // before the terrain worker supplies the actual particle destinations.
  Object.assign(material.defaultAttributeValues,{aTerrain:[0,0,0],aSurfaceLight:[0,0]});
  const particles = new THREE.Points(geometry, material);
  particles.name='ExpeditionParticleField';
  particles.layers.enable(PROLOGUE_SKY_LAYER);
  host.dataset.particleField=particles.uuid;host.dataset.particleUuid=particles.uuid;host.dataset.particleCount=String(count);host.dataset.particleCapacity=String(count);host.dataset.particleActiveCount=String(count);
  particles.frustumCulled = false;
  particles.renderOrder = 4;
  const uniforms = material.uniforms;
  const endEye = new THREE.Vector3();
  const endTarget = new THREE.Vector3();
  const launchEye = START_EYE.clone();
  let launchFov: number = PROLOGUE_FOV;
  let focus = 0;
  let phase: ProloguePhase = 'idle';
  let particleBudget = count;
  let charge = 0, progress = 0, burst = 0;
  const dragVelocity = new THREE.Vector2();
  const dragDisplacement = new THREE.Vector2();
  const metalDrag = new THREE.Vector2();
  let dragEnergy = 0, holdTime = 0;
  let pointerSampled = false;
  let nameGravity: ReturnType<typeof createNameGravity> | undefined;
  let gravitySettle = 0;
  let gravityKick = 0;
  let loadingProgress=0, loadingTarget=0, finaleProgress=0;
  let held = false, waitingForName = false, completeSent = false, disposed = false;
  let chargeInput:'pointer'|'key'='key';
  let ridgeCueSent = false;
  let wordmark: WordmarkBuffers | undefined;
  let nameReadySent = false;
  let shortBurstCount = 0;
  let entryWake: {remaining: number; isAudioRunning: () => boolean; drewName: boolean} | undefined;
  let runId=0;
  let publishClock = .1;
  const risingEye=new THREE.Vector3(),risingTarget=new THREE.Vector3(),currentTarget=new THREE.Vector3(),releaseOffset=new THREE.Vector3();
  const previousFlightEye=new THREE.Vector3();
  const compassEnabled = !mobile && !reducedMotion;

  const pivot = {x:SPAWN.x, y:terrainHeight(SPAWN.x, SPAWN.z) + WALK_CAMERA.aimHeight, z:SPAWN.z};
  const shoulder = mobile ? 0 : WALK_CAMERA.shoulder;
  setWalkEye(endEye, pivot, 0, WALK_CAMERA.pitch, WALK_CAMERA.distance, shoulder);
  setWalkAim(endTarget, pivot, 0, endEye, shoulder);
  const setPhase = (next: ProloguePhase) => {
    phase = next; host.dataset.prologuePhase = next;
    publishClock = 0;
    onPhase(next, next === 'transit' ? progress : charge);
  };
  const setLens = (fov:number) => {
    if (Math.abs(fov-camera.fov)<.0001) return;
    camera.fov=fov; camera.updateProjectionMatrix();
  };
  const resetCamera = () => { camera.fov=PROLOGUE_FOV;camera.updateProjectionMatrix();camera.position.copy(START_EYE); camera.lookAt(START_TARGET); };
  const clearTrail = () => {
    if (traceTrail) options.onTrailLight?.(undefined, 0);
    traceTrail = false;
    uniforms.uArrivalHead.value = -1;
  };
  const clearGravity = () => {
    gravitySettle = 0;
    gravityKick = 0;
    uniforms.uNameDynamics.value = 0;
    uniforms.uReleaseSeconds.value = 0;
    nameGravity?.reset();
  };
  const syncParticleDrawCount = () => {
    // Until the star handoff begins, the shader clips every vertex outside the chips.
    const active = phase === 'transit' && metalRelease && impactAge <= RELEASE_TIMING.handoffStart
      ? Math.min(particleBudget, metalRelease.count) : particleBudget;
    if (geometry.drawRange.count !== active) geometry.setDrawRange(0, active);
  };
  const clearMetal = () => {
    releaseStart=releasePausedAt=impactAge=-1;
    uniforms.uMetalBlast.value.set(0,0,0);
    if (!metalRelease) return;
    host.style.removeProperty('--opening-flash');
    metalRelease.positions.dispose();
    metalRelease.normals.dispose();
    metalRelease = undefined;
    uniforms.uMetalReleaseCount.value = 0;
    uniforms.uMetalPositions.value = uniforms.uMetalNormals.value = null;
    uniforms.uMetalKick.value.set(0,0,0);
    syncParticleDrawCount();
  };
  const endIntro = (landed=false) => {
    metal?.stop();
    if (introAudioActive) options.onIntroEnd?.(landed);
    introAudioActive=false;
  };
  const beginTransit = () => {
    if (metalRelease) {
      uniforms.uMetalReleaseCount.value=metalRelease.count;
      uniforms.uMetalPositions.value=metalRelease.positions;
      uniforms.uMetalNormals.value=metalRelease.normals;
      if (!reducedMotion) uniforms.uMetalKick.value.set(metalDrag.x,metalDrag.y,0)
        .applyQuaternion(camera.quaternion).multiplyScalar(1.3);
      metal?.stop();
      options.onIntroCue?.({kind:'release-impact'});
    }
    // Keep the same paths if the terrain worker finishes during the flight.
    uniforms.uUnmappedFlight.value=formationReady?0:1;
    clearTrail();
    if (!reducedMotion&&!mobile) traceTrail=writeArrivalTrail(trail,options.discoveries??emptyDiscoveries)>0;
    launchEye.copy(camera.position);
    launchFov=camera.fov;
    uniforms.uReleaseAnchor.value.copy(launchEye);
    uniforms.uRelease.value=0;
    uniforms.uReleaseCarry.value=1;
    progress=0;
    uniforms.uMode.value=1;
    setPhase('transit');
    if (!metalRelease) playCue('release');
  };
  const reset = () => {
    clearTrail();
    clearMetal();
    clearGravity();
    uniforms.uCompass.value = 0;
    phase = 'idle'; charge = 0; progress = 0; burst = 0; held = false; waitingForName = false; completeSent = false; ridgeCueSent = false; shortBurstCount = 0; publishClock = .1;
    uniforms.uMode.value = 0; uniforms.uAspect.value = camera.aspect; uniforms.uCharge.value = 0; uniforms.uBurst.value = 0; uniforms.uProgress.value = 0; uniforms.uRelease.value = 0; uniforms.uReleaseCarry.value = 0; uniforms.uUnmappedFlight.value = 0; uniforms.uReleaseAnchor.value.copy(START_EYE); uniforms.uFade.value = 1; uniforms.uLoading.value=0;uniforms.uFinaleProgress.value=0;
    pointer.set(0, 0); pointerSampled=false; uniforms.uPointer.value.copy(pointer); dragVelocity.set(0,0); dragDisplacement.set(0,0); dragEnergy=0; holdTime=0; uniforms.uDragVelocity.value.set(0,0); uniforms.uDragEnergy.value=0; uniforms.uHoldTime.value=0; uniforms.uHover.value=0; focus=0; onReveal(0); onSky?.(restingSky,0); resetCamera(); setPhase('idle');
  };
  const finish = (landed=false) => { if (completeSent) return; endIntro(landed); clearMetal(); clearTrail(); clearGravity(); completeSent = true; uniforms.uReleaseCarry.value = 0; uniforms.uFade.value = 0; particles.visible = false; setPhase('land'); onSky?.(0,1); onReveal(1); playCue('land'); onComplete(landed); };
  const wordmarkReady = (options.wordmark ?? Promise.resolve(undefined)).then(prepared => {
    if (disposed) return;
    wordmark = prepared?.fineGrains === gravityField && prepared.names.length === count * 3
      ? prepared
      : buildWordmarkBuffers(count, gravityField);
    const name = new THREE.BufferAttribute(wordmark.names, 3);
    geometry.setAttribute('position', name);
    geometry.setAttribute('aName', name);
    geometry.setAttribute('aPortrait', new THREE.BufferAttribute(wordmark.portraits, 2));
    geometry.setAttribute('aEngraving', new THREE.BufferAttribute(wordmark.engraving, 2));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(wordmark.seeds, 1));
  });
  const showWordmark = (currentRun: number) => {
    const opening=phase!=='finale';
    void Promise.all([wordmarkReady,opening?metal?.ready:undefined]).then(() => {
      if (disposed || currentRun !== runId || !wordmark) return;
      particles.visible = true;
      if (opening && !nameReadySent) {
        nameReadySent = true;
        onNameReady?.();
      }
    }).catch(()=>{if(opening&&!disposed&&currentRun===runId)options.onNameError?.();});
  };
  const controller: PrologueController = {
    particles,
    previewLoading() {
      if(disposed)return;
      endIntro();
      clearMetal();
      entryWake = undefined;
      clearTrail();
      clearGravity();
      const currentRun=++runId;held=false;charge=0;progress=0;loadingProgress=0;loadingTarget=0;finaleProgress=0;completeSent=false;ridgeCueSent=false;
      uniforms.uMode.value=3;uniforms.uLoading.value=0;uniforms.uFormation.value=0;uniforms.uFinaleProgress.value=0;uniforms.uProgress.value=0;uniforms.uBurst.value=0;uniforms.uCharge.value=0;uniforms.uHover.value=0;uniforms.uFade.value=1;focus=0;onSky?.(0,0);resetCamera();setPhase('loading');
      if(!particles.parent)scene.add(particles);
      particles.visible=!!wordmark;
      showWordmark(currentRun);
    },
    setLoading(value) {
      if(disposed||phase!=='loading')return;
      loadingTarget=Math.max(loadingTarget,clamp(value));
    },
    start(isAudioRunning, preview=false) {
      if (disposed) return;
      const currentRun=++runId;
      previewTime = preview ? 0 : undefined;
      // The painted title has already presented the whole wordmark. Match it
      // on the first interactive draw and let the entry light trace the form.
      uniforms.uFormation.value = 1;
      reset();
      introAudioActive=!!metal;
      metal?.start();
      uniforms.uEntry.value = isAudioRunning ? 1 : 0;
      entryWake = !metal && isAudioRunning
        ? {remaining: .5, isAudioRunning, drewName: false}
        : undefined;
      particles.visible = preview && nameReadySent;
      if (!particles.parent) scene.add(particles);
      if (!particles.visible) showWordmark(currentRun);
    },
    previewStrike(letter) { if (previewTime !== undefined) metal?.previewStrike(letter); },
    beginCharge(xNdc, yNdc, input='key') {
      if (disposed || !wordmark || releaseStart>=0 || held || phase!=='idle' ||
        (waitingForName&&chargeInput!==input)) return;
      pointer.set(clamp(xNdc, -1, 1), clamp(yNdc, -1, 1));
      // A physical hold can outlive the load while the opening shot is still playing.
      const queued=waitingForName;
      chargeInput=input;
      waitingForName = !!metal && !metal.canCharge();
      if (waitingForName) return;
      metalDrag.set(0,0);
      charge = 0; uniforms.uCharge.value = 0; held = true; dragVelocity.set(0,0); dragDisplacement.set(0,0); dragEnergy=0; holdTime=0; uniforms.uDragVelocity.value.set(0,0); uniforms.uDragEnergy.value=0; uniforms.uHoldTime.value=0;
      uniforms.uPointer.value.copy(pointer);
      pointerSampled = true;
      if(input==='pointer'&&!queued)metal?.pressLetter(pointer);
      setPhase('charging');
      if (!metal) playCue('charge');
    },
    movePointer(xNdc, yNdc, allowSweep) {
      if (disposed || phase === 'transit' || phase === 'land') return;
      const x = clamp(xNdc, -1, 1);
      const y = clamp(yNdc, -1, 1);
      if (held || (gravityField && pointerSampled)) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        dragDisplacement.x += dx;
        dragDisplacement.y += dy;
        if (held && metal) {
          // A deliberate reversal releases the tension from the previous stroke.
          if (dx*dx+dy*dy > .000004 && metalDrag.x*dx+metalDrag.y*dy < 0) metalDrag.set(0,0);
          metalDrag.set(metalDrag.x+dx*18,metalDrag.y+dy*18).clampLength(0,2.4);
        }
      }
      pointer.set(x, y);
      metal?.moveCursor(pointer,!!allowSweep&&phase==='idle'&&!waitingForName);
      if (!pointerSampled || !held || !gravityField) uniforms.uPointer.value.copy(pointer);
      pointerSampled = true;
      uniforms.uHover.value = 1;
    },
    leavePointer(){metal?.leaveCursor();},
    endCharge(input='key') {
      if(chargeInput!==input)return;
      waitingForName = false;
      if (disposed || !held) return;
      held = false;
      if (charge >= 1) {
        if (metal) {
          metal.cancelStrike();
          releaseStart=previewTime ?? performance.now();
          options.onIntroCue?.({kind:'release',reducedMotion});
          metal.prepareRelease(1);
          metalRelease=metal.release(camera);
          metal.prepareRelease(0);
        }
        if (metalRelease) {
          return;
        }
        releaseStart=-1;
        endIntro();
        beginTransit();
      }
      else {
        const strength = metal ? introGripStrength(charge) : 0;
        const vent = strength > 0 ? {strength,pan:chargeInput==='pointer'?pointer.x:0} : undefined;
        burst = .35 + charge * .65; charge = 0;
        gravityKick = burst;
        if (!gravityField) uniforms.uCharge.value = 0;
        shortBurstCount += 1; onShortBurst?.(shortBurstCount);
        options.onIntroCue?.({kind:'charge-cancel',vent});
        playCue('cancel');
        if(vent)metal?.releaseGrip(vent.strength,vent.pan);
        else if(input!=='pointer'||!metal?.strikeLetter(pointer))playCue('short-burst');
        setPhase('idle');
      }
    },
    cancelCharge(){waitingForName=false;metal?.cancelStrike();if(disposed||!held)return;held=false;charge=0;uniforms.uCharge.value=0;options.onIntroCue?.({kind:'charge-cancel'});playCue('cancel');setPhase('idle');},
    setReleasePaused(paused) {
      if (releaseStart < 0 || previewTime !== undefined) return;
      // The sound context also pauses in a hidden tab. Retain the same point
      // in the sub-frame impact clock when the tab starts rendering again.
      if (paused) {
        if (releasePausedAt < 0) releasePausedAt = performance.now();
      } else if (releasePausedAt >= 0) {
        releaseStart += performance.now() - releasePausedAt;
        releasePausedAt = -1;
      }
    },
    setParticleBudget(scale, mode) {
      if (disposed) return;
      lowOpening=mobile||mode==='low';
      metal?.setLow(lowOpening);
      particleBudget=prologueParticleBudget(count,scale,mode);
      syncParticleDrawCount();
      host.dataset.particleActiveCount=String(particleBudget);
    },
    setArrivalRaster(scale) { uniforms.uArrivalRaster.value=scale; },
    setFinaleScale(scale) { uniforms.uFinaleScale.value=scale; },
    attachFormation(targets) {
      if (disposed || formationReady) return;
      registerTerrain(targets);
      formationReady = true;
      if (targets.summit) uniforms.uOpeningSummit.value.fromArray(targets.summit);
      else uniforms.uOpeningSummit.value.copy(openingSummit(targets.positions));
      host.dataset.particleFormation = 'attached';
    },
    skip() { if (disposed || (canRevealLand && !canRevealLand())) return;runId++;held=false;ridgeCueSent=true;playCue('cancel'); progress = 1; uniforms.uProgress.value = 1; uniforms.uMode.value = 2; camera.fov=WALK_CAMERA.fov;camera.updateProjectionMatrix();camera.position.copy(endEye); camera.lookAt(endTarget); onReveal(1); finish(); },
    beginFinale(anchor) {
      if(disposed)return;
      clearTrail();
      clearGravity();
      onSky?.(0,1);
      const currentRun=++runId;held=false;charge=0;progress=0;burst=0;finaleProgress=0;completeSent=false;ridgeCueSent=false;uniforms.uMode.value=4;uniforms.uFinaleProgress.value=0;uniforms.uProgress.value=0;uniforms.uBurst.value=0;uniforms.uCharge.value=0;uniforms.uReleaseCarry.value=0;uniforms.uHover.value=0;uniforms.uFinaleAnchor.value.copy(anchor);uniforms.uFade.value=1;
      if(!particles.parent)scene.add(particles);particles.visible=!!wordmark;phase='finale';host.dataset.prologuePhase='finale';publishClock=0;onPhase('finale',0);
      showWordmark(currentRun);
    },
    hide() { if(disposed)return;endIntro();clearMetal();clearTrail();clearGravity();onSky?.(0,0);runId++;held=false;particles.visible=false;uniforms.uCharge.value=0;uniforms.uBurst.value=0;uniforms.uProgress.value=0;uniforms.uRelease.value=0;uniforms.uReleaseCarry.value=0;uniforms.uLoading.value=0;uniforms.uFinaleProgress.value=0; },
    update(dt, time) {
      if (disposed || !particles.visible || !wordmark) return;
      if (previewTime !== undefined) previewTime=time*1000;
      let delta = Math.min(Math.max(dt, 0), .05);
      if (releaseStart>=0) {
        const age=((previewTime ?? performance.now())-releaseStart)/1000;
        if (age<RELEASE_TIMING.vacuum) {
          metal?.prepareRelease(smooth(clamp(age/RELEASE_TIMING.vacuum)));
          return;
        }
        impactAge=age-RELEASE_TIMING.vacuum;
        if (phase==='charged') {
          delta=Math.min(delta,impactAge);
          beginTransit();
        }
        const flight=releaseFlightTime(age,reducedMotion);
        uniforms.uMetalBlast.value.set(impactAge,flight,reducedMotion?.52:1);
        syncParticleDrawCount();
      }
      uniforms.uAspect.value=camera.aspect;
      uniforms.uReleaseCarry.value = phase === 'transit' ? prologueReleaseLightBlend(progress) : 0;
      uniforms.uPointScale.value=Math.min(30,Math.max(14,host.clientHeight*.025));
      uniforms.uNamePixelRatio.value=options.effectPixelRatio?.() ?? renderer?.getPixelRatio() ?? 1;
      if(phase!=='transit')uniforms.uTime.value=time;
      if (phase !== 'transit' || !gravityField) uniforms.uHover.value=Math.max(0,uniforms.uHover.value-delta*.8);
      publishClock += delta;
      if(phase==='loading'){uniforms.uFormation.value=clamp(uniforms.uFormation.value+delta/1.8);loadingProgress+=(loadingTarget-loadingProgress)*Math.min(1,delta*8);uniforms.uLoading.value=loadingProgress;onSky?.(restingSky*ease((loadingProgress-.78)/.22),0);camera.position.copy(START_EYE);camera.position.x+=Math.sin(time*.18)*.18;camera.lookAt(START_TARGET);if(publishClock>=.1){publishClock=0;onPhase('loading',loadingProgress);}return;}
      if(phase==='finale'){finaleProgress=clamp(finaleProgress+delta/5.6);uniforms.uFinaleProgress.value=finaleProgress;if(publishClock>=.1){publishClock=0;onPhase('finale',finaleProgress);}return;}
      if (waitingForName && phase === 'idle' && metal?.canCharge()) controller.beginCharge(pointer.x,pointer.y,chargeInput);
      if (phase === 'charging' || phase === 'charged') {
        holdTime += delta; uniforms.uHoldTime.value=holdTime;
        charge = clamp(charge + delta / INTRO_TIMING.chargeDuration);
        uniforms.uCharge.value = charge; uniforms.uBurst.value = burst;
        if (gravityField) uniforms.uPointer.value.lerp(pointer, 1 - Math.exp(-delta * 17));
        if (charge >= 1 && phase !== 'charged') { setPhase('charged'); if(!metal)playCue('charged'); }
      } else if (phase === 'idle' && gravityField) {
        const easedCharge = THREE.MathUtils.damp(uniforms.uCharge.value, 0, 13, delta);
        uniforms.uCharge.value = easedCharge < .001 ? 0 : easedCharge;
      }
      if (compassEnabled && (phase === 'idle' || phase === 'charging' || phase === 'charged')) {
        // The same grains ease home if the visitor lets go halfway through.
        const pull = smooth(clamp((charge - .015) / .15)) * (1 - smooth(clamp((charge - .43) / .22)));
        const tension = THREE.MathUtils.damp(uniforms.uCompass.value, pull, 22, delta);
        uniforms.uCompass.value = tension < .001 ? 0 : tension;
      }
      // Integrate mouse events once per frame. A high-polling mouse should
      // pull the same ribbon as a trackpad moving at the same screen speed.
      if ((phase !== 'transit' || !gravityField) && (held || dragDisplacement.lengthSq() > 0 || dragEnergy > .001 || dragVelocity.lengthSq() > .00001)) {
        const speed = dragDisplacement.multiplyScalar(1 / Math.max(delta, .001)).clampLength(0, 2.4);
        const moving = speed.lengthSq() > .00001;
        dragVelocity.lerp(speed, 1 - Math.exp(-delta * (moving ? 18 : 5)));
        dragEnergy = THREE.MathUtils.damp(dragEnergy, Math.min(1, speed.length()), moving ? 16 : 4, delta);
        uniforms.uDragVelocity.value.copy(dragVelocity);
        uniforms.uDragEnergy.value = dragEnergy;
        dragDisplacement.set(0, 0);
      }
      if (held) {
        metalDrag.multiplyScalar(Math.exp(-delta*18));
        if (metal) options.onIntroCharge?.(charge,chargeInput==='pointer'?metalDrag.length()/2.4:0,pointer.x);
        else options.onGrainMotion?.(holdTime, pointer.x, dragEnergy, charge);
      }
      burst = Math.max(0, burst - delta * 1.7); uniforms.uBurst.value = burst;
      if (phase === 'transit') {
        const previousProgress = progress;
        const landReady = canRevealLand?.() ?? true;
        // Keep the release and final shoulder handoff at their original pace.
        // Accelerate across the open sky, then ease down before the canopy pass.
        const pace=introTransitPace(progress,mobile);
        // A slow desktop can still hold in the stars before revealing terrain.
        let flightSpeed = 1;
        if (!formationReady) flightSpeed -= THREE.MathUtils.smoothstep(progress, .12, .20);
        else if (!landReady) flightSpeed -= THREE.MathUtils.smoothstep(progress, .24, PROLOGUE_RIDGE_BEAT - .015);
        progress = clamp(progress + delta * flightSpeed * pace / PROLOGUE_TIMELINE_SECONDS, 0, formationReady ? 1 : .20);
        uniforms.uProgress.value = progress; uniforms.uAspect.value = camera.aspect;
        uniforms.uReleaseSeconds.value = progress * PROLOGUE_TIMELINE_SECONDS;
        if (introAudioActive&&previousProgress<INTRO_TRANSIT.ribbons&&progress>=INTRO_TRANSIT.ribbons)
          options.onIntroCue?.({kind:'ribbon-flight'});
        if (!ridgeCueSent && previousProgress < PROLOGUE_RIDGE_BEAT && progress >= PROLOGUE_RIDGE_BEAT) {
          ridgeCueSent=true;
          if(introAudioActive)options.onIntroCue?.({kind:'ridge-chord'});
          else playCue('ridge');
        }
        if(introAudioActive&&previousProgress<INTRO_TRANSIT.rainforest&&progress>=INTRO_TRANSIT.rainforest)
          options.onIntroCue?.({kind:'rainforest'});
        if (previousProgress < ARCH_KEYSTONE_BEAT && progress >= ARCH_KEYSTONE_BEAT) playCue('arch');
        const reveal = prologueReveal(progress); onReveal(reveal,progress);
        const arc = prologueCameraArc(progress);
        const release = prologueReleaseBeat(progress, reducedMotion);
        const arrival = rainforestArrivalCamera(progress, reducedMotion);
        const vista = mobile||reducedMotion ? 0 : ease((progress-.684)/.092)*(1-ease((progress-.793)/.084));
        uniforms.uRelease.value = release.filament;
        // Leave the extra dive through the near dust arm to the full-motion
        // shot. The reduced-motion camera keeps the slower rise and descent.
        const flyby = reducedMotion ? 0 : ease((progress-.06)/.21)*(1-ease((progress-.39)/.26));
        const night = THREE.MathUtils.lerp(restingSky + chargingSky*focus, 1, ease(progress/.18));
        onSky?.(night*(1-ease((progress-.69)/.25)), progress);
        const lensPull = gravityField ? 3 : 7;
        const starFov = launchFov + (PROLOGUE_FOV-launchFov)*arc.rise + 6*flyby - lensPull*release.pull + 5*release.open;
        const lensKick=metalRelease&&!reducedMotion ? 8*Math.exp(-impactAge/.115) : 0;
        setLens(starFov+(WALK_CAMERA.fov-starFov)*arc.settle+arrival.canopy*1.05+vista*4.8+lensKick);
        risingEye.lerpVectors(launchEye, STAR_EYE, arc.rise);
        risingTarget.lerpVectors(START_TARGET, STAR_TARGET, arc.rise);
        previousFlightEye.copy(camera.position);
        camera.position.lerpVectors(risingEye, endEye, arc.settle);
        currentTarget.lerpVectors(risingTarget, endTarget, arc.settle);
        releaseOffset.subVectors(START_TARGET, launchEye).multiplyScalar(release.pull * (gravityField ? .058 : .14));
        camera.position.add(releaseOffset);
        currentTarget.lerp(START_TARGET, release.pull * .12);
        // Cross the nearer arm while the high ridge stays in view. Both
        // offsets decay to zero before the player receives the camera.
        const drift=reducedMotion ? 0 : 8.2*ease(progress/.38)*(1-ease((progress-.40)/.42));
        camera.position.x+=drift;
        camera.position.z-=24*flyby;
        camera.position.y-=4.8*flyby;
        camera.position.x+=arrival.canopy*2.20;
        camera.position.y+=arrival.canopy*.84+vista*9.4;
        currentTarget.x+=3.4*flyby;
        currentTarget.y-=7.4*flyby;
        // Follow the escaping strand down to the same stone gate that frames
        // the player's first view. Ease off it before handing over the shoulder.
        const gateLook = .58 * ease((progress-.39)/.25) * (1-ease((progress-.69)/.21));
        currentTarget.lerp(archFocus, gateLook);
        // Hold the upper rock and its waterfalls in frame while the particles
        // settle, then hand the composition back to the path and shoulder.
        if (!mobile && !reducedMotion) {
          const skyline = ease((progress-.43)/.12)*(1-ease((progress-.66)/.12));
          currentTarget.x += 3.6*skyline;
          currentTarget.y += 7.4*skyline;
        }
        // Starlight drains from the gate onto the surveyed paving. The light on
        // the rock, the camera's glance and the leading grains share this clock.
        if (traceTrail && progress >= .69) {
          const head = -.30 + 1.48 * smooth(clamp((progress - .704) / .278));
          uniforms.uArrivalHead.value = head;
          const span = clamp(head) * (trail.length - 1);
          const link = Math.min(Math.floor(span), trail.length - 2);
          trailLight.lerpVectors(trail[link], trail[link + 1], span - link);
          const lit = smooth(clamp((head + .04) / .16)) * (1 - smooth(clamp((head - .91) / .21)));
          options.onTrailLight?.(trailLight, 2.3 * lit);
          currentTarget.lerp(trailLight, .16 * lit * (1 - ease((progress - .86) / .10)));
        }
        // Keep the horizon and the explorer in frame as the water comes into view.
        currentTarget.lerp(bankFocus,arrival.water*.27);
        // Open above the canopy long enough to read the whole watershed.
        // The shoulder camera and its approach target take over below it.
        currentTarget.lerp(VALLEY_VISTA,vista*.61);
        camera.lookAt(currentTarget);
        camera.rotateZ(.023*flyby-.054*arrival.canopy+.025*arrival.water);
        if (metalRelease) {
          if (progress >= .34) clearMetal();
          else if (!reducedMotion && impactAge < .50) {
            const shake=2*launchEye.distanceTo(START_TARGET)*Math.tan(camera.fov*Math.PI/360)
              *8/Math.max(1,host.clientHeight)*Math.exp(-impactAge*10);
            camera.translateX(shake*Math.sin(157*impactAge));
            camera.translateY(shake*.66*Math.sin(128*impactAge+1.1));
            if (lowOpening) host.style.setProperty('--opening-flash',String(.7*Math.exp(-impactAge/.044)));
          } else host.style.removeProperty('--opening-flash');
        }
        if(introAudioActive&&progress>=INTRO_TRANSIT.ribbons)
          options.onIntroFlight?.(progress,previousFlightEye.distanceTo(camera.position)/Math.max(.001,delta));
        uniforms.uFade.value = 1 - smooth(clamp((progress - .96) / .04));
        if (progress >= 1) { uniforms.uMode.value = 2; finish(true); }
      } else if (phase === 'idle' || phase === 'charging' || phase === 'charged') {
        uniforms.uFormation.value=clamp(uniforms.uFormation.value+delta/.48);
        if (entryWake && particles.visible) {
          // Present the interactive name immediately. The following frame can
          // start the light and the dial chime together once audio is ready.
          const wake = entryWake;
          // Count rendered opening time so a delayed first shader submission
          // cannot spend the entire chime window before a visitor sees the name.
          if (wake.drewName) wake.remaining -= delta;
          const expired = wake.remaining <= 0;
          const audioReady = !expired && wake.isAudioRunning();
          if (wake.drewName && (audioReady || expired)) {
            uniforms.uEntry.value = 0;
            if (audioReady) playCue('wake');
            entryWake = undefined;
          }
          wake.drewName = true;
        }
        uniforms.uEntry.value = Math.min(1, uniforms.uEntry.value + delta / 1.1);
        focus += (ease(charge)-focus)*(1-Math.exp(-delta*10));
        setLens(PROLOGUE_FOV-(gravityField ? .8 : 2.2)*focus);
        camera.position.copy(START_EYE);
        camera.position.x += Math.sin(time*.18)*.18;
        camera.position.x += focus * (.22 * pointer.x + .13 * Math.sin(holdTime * .53));
        camera.position.y += focus * .10 * pointer.y;
        camera.position.z -= (gravityField ? .12 : .34)*focus;
        camera.lookAt(START_TARGET);
        metal?.frame(delta,uniforms.uCharge.value,pointer,held,metalDrag);
        if (gravityRenderer && !metal) {
          if (held || gravityKick > 0 || dragEnergy > .045) gravitySettle = 1.15;
          if (gravitySettle > 0 && delta > 0) {
            nameGravity ??= createNameGravity(gravityRenderer, wordmark.names, wordmark.portraits);
            const layout = uniforms.uNameLayout.value = camera.aspect;
            // Cast from the actual pointer. The spring already filters its
            // motion, and another filter here lets the light outrun the grain.
            camera.updateMatrixWorld();
            gravityRay.set(pointer.x, pointer.y, 0).unproject(camera).sub(camera.position);
            gravityRay.multiplyScalar(-camera.position.z / gravityRay.z).add(camera.position);
            gravityCenter.set(gravityRay.x, gravityRay.y);
            const [displacement, velocity] = nameGravity.advance(delta, layout, gravityCenter,
              dragVelocity, uniforms.uCharge.value, holdTime, gravityKick);
            uniforms.uNameDisplacement.value = displacement;
            uniforms.uNameVelocity.value = velocity;
            uniforms.uNameDynamics.value = smooth(clamp(gravitySettle / .24));
            gravityKick = 0;
            gravitySettle = Math.max(0, gravitySettle - delta);
          } else if (uniforms.uNameDynamics.value > 0) {
            clearGravity();
          }
        }
        onSky?.(restingSky+chargingSky*focus,0);
      }
      if (publishClock >= .1) {
        publishClock = 0;
        onPhase(phase, phase === 'transit' ? progress : charge);
      }
    },
    renderOpening() { return metal?.render(0) ?? false; },
    impactAge() { return !lowOpening&&!reducedMotion&&impactAge>=0&&impactAge<1.04 ? impactAge : undefined; },
    active() { return !disposed && particles.visible && phase !== 'land'; },
    dispose() { if (disposed) return; endIntro();metal?.dispose();clearMetal();clearTrail(); disposed = true; onSky?.(0,0); scene.remove(particles); nameGravity?.dispose(); geometry.dispose(); material.dispose(); delete host.dataset.prologuePhase;delete host.dataset.particleField;delete host.dataset.particleUuid;delete host.dataset.particleCount;delete host.dataset.particleCapacity;delete host.dataset.particleActiveCount; },
  };
  return controller;
}
