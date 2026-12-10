import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {TTFLoader} from 'three/addons/loaders/TTFLoader.js';
import {Font} from 'three/addons/loaders/FontLoader.js';
import {TextGeometry} from 'three/addons/geometries/TextGeometry.js';
import {MeshSurfaceSampler} from 'three/addons/math/MeshSurfaceSampler.js';
import {makeForgeParticles, makeWarpStars, openingRandom, type OpeningSample} from './metal-opening-effects';
import {createOpeningCourier} from './opening-courier';
import {INTRO_TIMING, INTRO_WORD_FINISHED, introShimmerPan, type IntroCue} from './intro-timeline';
import {forgeMaterial, studioLight, type MetalContact} from './metal-opening-material';
import {createMetalOptics} from './metal-opening-optics';
import {createMetalInteraction} from './metal-opening-interaction';
import {AdventureBloomPass} from './bloom-pass';
import {prepareOpeningTypeface} from './intro-typeface';

const NAME = 'ZACK SHI';
const VIEW_DISTANCE = 9;
const HOLD_CUE = INTRO_WORD_FINISHED+1.2;
const TEXTURE_WIDTH = 256;
const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;

type Letter = {
  mesh: THREE.Mesh<TextGeometry, THREE.MeshPhysicalMaterial>;
  reveal: {value: number};
  heat: {value: number};
  time: {value: number};
  height: number;
  restY: number;
  start: number;
};

type MetalSample = OpeningSample & {tremorSin: number; tremorCos: number};
function makeWord(font: Font, low: boolean, contact: MetalContact, portrait: {value: number}) {
  const letters: Letter[] = [];
  const group = new THREE.Group();
  const samples: MetalSample[] = [];
  const random = openingRandom(0x6faed03);
  const sample = new THREE.Vector3(), normal = new THREE.Vector3();
  let advance = 0, left = Infinity, right = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  for (const char of NAME) {
    const width = font.data.glyphs[char].ha / font.data.resolution;
    if (char === ' ') {
      advance += width * 1.12;
      continue;
    }
    const geometry = new TextGeometry(char, {
      font, size: 1, depth: .22, bevelEnabled: true, bevelThickness: .035,
      bevelSize: .022, bevelSegments: low ? 2 : 5, curveSegments: low ? 5 : 10,
    });
    geometry.computeBoundingBox();
    const {min,max} = geometry.boundingBox!;
    const centerX = (min.x + max.x) * .5, centerY = (min.y + max.y) * .5;
    left = Math.min(left, advance + min.x);
    right = Math.max(right, advance + max.x);
    minY = Math.min(minY, min.y); maxY = Math.max(maxY, max.y);
    geometry.translate(-centerX, -centerY, -.11);
    const height = max.y-min.y;
    const {material, reveal, heat, time} = forgeMaterial(low, height, contact, portrait);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'MetalLetter-' + char;
    mesh.position.set(advance + centerX, centerY, 0);
    group.add(mesh);
    letters.push({mesh, reveal, heat, time, height, restY: centerY,
      start:INTRO_TIMING.firstLetter+letters.length*INTRO_TIMING.letterSpacing});
    advance += width + .052;
  }
  const center = (left+right)*.5, middle = (minY+maxY)*.5;
  const sampleTotal = low ? 4000 : 12000;
  const sampledPhase = new THREE.Color();
  for (const [index, letter] of letters.entries()) {
    letter.mesh.position.x -= center;
    letter.restY -= middle;
    letter.mesh.position.y = letter.restY;
    const geometry = letter.mesh.geometry;
    const vertices = geometry.getAttribute('position');
    const phases = new Float32Array(vertices.count * 3);
    for (let vertex = 0; vertex < vertices.count; vertex++) {
      const phase = vertices.getX(vertex)*12 + vertices.getY(vertex)*21 + vertices.getZ(vertex)*9;
      phases[vertex*3] = Math.sin(phase);
      phases[vertex*3+1] = Math.cos(phase);
    }
    // The sampler can interpolate a vertex attribute through its color
    // output. Reuse the position's barycentric weights for the vertex wave.
    geometry.setAttribute('color', new THREE.BufferAttribute(phases, 3));
    // The r184 addon exposes deterministic sampling, which is missing from
    // the matching declaration package.
    const sampler = new MeshSurfaceSampler(letter.mesh) as MeshSurfaceSampler & {
      setRandomGenerator: (random: () => number) => MeshSurfaceSampler;
    };
    geometry.deleteAttribute('color');
    sampler.setRandomGenerator(random).build();
    const sampleCount = Math.floor((index+1)*sampleTotal/letters.length) - Math.floor(index*sampleTotal/letters.length);
    for (let point = 0; point < sampleCount; point++) {
      sampler.sample(sample, normal, sampledPhase);
      const target = sample.clone().add(letter.mesh.position);
      samples.push({point: target, normal: normal.clone(), letter: index,
        tremorSin: sampledPhase.r, tremorCos: sampledPhase.g});
    }
  }
  group.name = 'ForgedWordmark';
  return {group, letters, samples, low, width: right-left, height: maxY-minY};
}

function makeFlash() {
  const material = new THREE.ShaderMaterial({
    uniforms: {uFlash:{value:0}},
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform float uFlash; void main(){gl_FragColor=vec4(1.,.98,.94,uFlash);}',
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

export type MetalRelease = {positions: THREE.DataTexture; normals: THREE.DataTexture; count: number};

function createReleaseTextures(count: number): MetalRelease {
  const rows = Math.ceil(count / TEXTURE_WIDTH);
  const texture = () => new THREE.DataTexture(new Float32Array(TEXTURE_WIDTH * rows * 4),
    TEXTURE_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
  return {positions: texture(), normals: texture(), count};
}

export function createMetalOpening(renderer: THREE.WebGLRenderer, host: HTMLElement,
  options: {compact: boolean; low: boolean; reduced: boolean;
    effectPixelRatio?: () => number;
    openingTypeface?: Promise<ArrayBuffer>;
    openingAudioPending?: () => boolean;
    cue: (event: IntroCue) => void; followFlyby: (pan:number) => void; followShimmer:(pan:number)=>void}) {
  const shot = new THREE.Scene();
  shot.background = new THREE.Color('#07090c');
  const camera = new THREE.PerspectiveCamera(50, 1, .05, 60);
  const stars = makeWarpStars(options.compact ? 330 : 650);
  stars.material.depthTest = true;
  const flash = makeFlash();
  const key = new THREE.DirectionalLight('#ffd4a2',.40);
  key.position.set(-3, 5, 5);
  const rim = new THREE.DirectionalLight('#7fb6c8',.24);
  rim.position.set(3, 2, -4);
  shot.add(stars,flash,key,rim);
  let word: ReturnType<typeof makeWord> | undefined;
  let trail: ReturnType<typeof makeForgeParticles> | undefined;
  let courier: ReturnType<typeof createOpeningCourier> | undefined;
  let interaction: ReturnType<typeof createMetalInteraction> | undefined;
  let studio: THREE.WebGLRenderTarget | undefined;
  let preparedRelease: MetalRelease | undefined;
  let composer: EffectComposer | undefined;
  let bloom: AdventureBloomPass | undefined;
  let output: OutputPass | undefined;
  let optics: ReturnType<typeof createMetalOptics> | undefined;
  let disposed = false;
  let age = 0, active = false, wobble = 0, heat = 0, chargedAge = -1, impacts = 0;
  let audioLeadRemaining = 0;
  let roll = 0;
  let width = 0, height = 0, ratio = 0;
  const yaw = {value: 0, velocity: 0}, pitch = {value: 0, velocity: 0};
  const gripReturn = {value: 0, velocity: 0};
  const projectedCourier = new THREE.Vector3();
  const courierFocus = new THREE.Vector3();
  const projectedTitle = new THREE.Vector3();
  const contact: MetalContact = {strength: {value: 0}, point: {value: new THREE.Vector2()}};
  const portraitTitle = {value: 0};
  const isPortrait = () => width && height ? width < height : host.clientWidth < host.clientHeight;
  let indicator: HTMLElement | null = null;
  let indicatedCharge = 0;
  const reduced = options.reduced;
  const releaseQuery = new URLSearchParams(location.search);
  const prewarmRelease = !(releaseQuery.has('debug') && releaseQuery.get('release-residency') === 'reference');
  let requestedLow = options.low;
  let typeface: Font | undefined;
  const typefaceRequest = new AbortController();
  const ready = (options.openingTypeface ?? prepareOpeningTypeface(typefaceRequest.signal)).then(buffer => {
    if (disposed) return;
    typeface = new Font(new TTFLoader().parse(buffer));
    buildTitle(typeface, requestedLow);
    warmTitle();
  });
  function disposeTitle() {
    preparedRelease?.positions.dispose();
    preparedRelease?.normals.dispose();
    preparedRelease = undefined;
    interaction?.dispose();
    interaction=undefined;
    if (word) {
      shot.remove(word.group);
      for (const {mesh} of word.letters) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    if (trail) {
      shot.remove(trail);
      trail.geometry.dispose();
      trail.material.dispose();
    }
    if (courier) {
      shot.remove(courier.group);
      courier.dispose();
    }
    word = trail = courier = undefined;
  }
  function buildTitle(font: Font, low: boolean) {
    portraitTitle.value = host.clientWidth < host.clientHeight ? 1 : 0;
    const nextWord = makeWord(font, low, contact, portraitTitle);
    const {width: span, height} = nextWord;
    const nextPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.01*span,-2.64*height,-.37),
      new THREE.Vector3(-.70*span,-1.33*height,.11),
      new THREE.Vector3(-.37*span,-.72*height,.30),
      new THREE.Vector3(-.02*span,-.58*height,.39),
      new THREE.Vector3(.32*span,-.51*height,.41),
      new THREE.Vector3(.64*span,.43*height,.21),
      new THREE.Vector3(1.04*span,2.11*height,-.30),
    ]);
    const centers = nextWord.letters.map(({mesh})=>mesh.position.x);
    const nextTrail = makeForgeParticles(nextPath,nextWord.samples,centers,low ? 340 : 1300,
      low ? 92 : 338,height);
    nextTrail.material.uniforms.uWordMatrix.value = nextWord.group.matrix;
    disposeTitle();
    word = nextWord;
    trail = nextTrail;
    courier = reduced ? undefined : createOpeningCourier(nextPath,height,low);
    shot.add(word.group,trail);
    if (courier) shot.add(courier.group);
    interaction=createMetalInteraction(shot,camera,host,word.group,word.letters,reduced,options.cue);
  }
  const canCharge=()=>active&&age>=(reduced?INTRO_TIMING.reducedReveal:HOLD_CUE);
  const tilt = (state: {value: number; velocity: number}, target: number, frequency: number, dt: number) => {
    // Solve the critically damped spring over this render interval.
    const offset = state.value - target;
    const tangent = state.velocity + frequency * offset;
    const decay = Math.exp(-frequency * dt);
    state.value = target + (offset + tangent * dt) * decay;
    state.velocity = (state.velocity - frequency * tangent * dt) * decay;
  };
  function settleGrip(dt:number,held:boolean) {
    if(Math.abs(gripReturn.value)+Math.abs(gripReturn.velocity)<.00001)return;
    if(held){
      // A fresh grip catches the returning metal at its current pose.
      tilt(gripReturn,0,29,dt);
      return;
    }
    const damping=13, frequency=12;
    const offset=gripReturn.value;
    const tangent=(gripReturn.velocity+damping*offset)/frequency;
    const angle=frequency*dt, sine=Math.sin(angle), cosine=Math.cos(angle);
    const decay=Math.exp(-damping*dt);
    gripReturn.value=(offset*cosine+tangent*sine)*decay;
    gripReturn.velocity=frequency*(-offset*sine+tangent*cosine)*decay-damping*gripReturn.value;
  }
  function frame(dt: number, charge: number, pointer: THREE.Vector2, held: boolean, drag: THREE.Vector2) {
    if (!word || !trail || !active) return;
    const previous=age;
    // Keep drawing the first stars while the device opens. The riser and warp
    // keep their spacing, with a bounded lead-in if the device never answers.
    let advance = dt;
    if (!reduced && age<INTRO_TIMING.riser && age+dt>=INTRO_TIMING.riser &&
        audioLeadRemaining>0 && options.openingAudioPending?.()) {
      const heldFor = Math.min(dt,audioLeadRemaining);
      audioLeadRemaining -= heldFor;
      advance -= heldFor;
    }
    age += advance;
    const wordFinished=reduced?INTRO_TIMING.reducedReveal:INTRO_WORD_FINISHED;
    if(previous<wordFinished&&age>=wordFinished)options.cue({kind:'word-chord'});
    if (!reduced) {
      if (previous<INTRO_TIMING.riser && age>=INTRO_TIMING.riser) options.cue({kind:'riser'});
      if (previous<INTRO_TIMING.warpVacuum && age>=INTRO_TIMING.warpVacuum) options.cue({kind:'warp-vacuum'});
      if (previous<INTRO_TIMING.warpExit && age>=INTRO_TIMING.warpExit) options.cue({kind:'warp-exit'});
      const flyby=INTRO_TIMING.warpExit+INTRO_TIMING.flybySoundLead;
      if (courier && previous<flyby && age>=flyby) options.cue({kind:'flyby'});
      if(previous<INTRO_TIMING.shimmer&&age>=INTRO_TIMING.shimmer)options.cue({kind:'highlight'});
      if(age>=INTRO_TIMING.shimmer&&age<=INTRO_TIMING.shimmer+INTRO_TIMING.shimmerDuration)
        options.followShimmer(introShimmerPan(age));
    }
    const warpIn = age < INTRO_TIMING.warpStart ? 0 : 2**(10*(clamp((age-INTRO_TIMING.warpStart)/.38,0,1)-1));
    const warp = reduced ? 0 : warpIn * (1- smooth(age,1.17,INTRO_TIMING.warpExit));
    stars.material.uniforms.uWarp.value = warp;
    stars.material.uniforms.uAge.value = reduced ? 0 : age;
    stars.material.uniforms.uBelt.value = reduced ? 1 : smooth(age,1.64,4.12);
    const sinceExit=age-INTRO_TIMING.warpExit;
    camera.fov = 50+20*warp - (reduced ? 0 : 2*Math.sin(clamp(sinceExit/.28,0,1)*Math.PI));
    const exit = reduced || sinceExit < 0 ? 0 : Math.exp(-sinceExit*16) * Math.sin(sinceExit*97);
    if (charge >= 1 && chargedAge < 0) chargedAge = age;
    if (charge < .995) chargedAge = -1;
    const settle = age-chargedAge;
    const beat = reduced || chargedAge < 0 ? 0 : (1-Math.exp(-settle*64))*Math.exp(-settle*12);
    heat = THREE.MathUtils.damp(heat, charge, 15, dt);
    contact.point.value.copy(pointer);
    contact.strength.value = THREE.MathUtils.damp(contact.strength.value, held ? .45 : 0, held ? 28 : 35, dt);
    if (charge !== indicatedCharge) {
      if (!indicator?.isConnected) indicator = host.parentElement?.querySelector('.adv-gravity__charge') ?? null;
      if (indicator) {
        indicator.style.setProperty('--live-charge', String(charge));
        indicatedCharge = charge;
      }
    }
    const push = reduced ? 0 : smooth(age,3.35,5)*.03 + heat*.04;
    const tremor = reduced ? 0 : heat**2*.018;
    const driftX=Math.sin(age*14.1)*.64+Math.sin(age*27.7)*.36;
    const driftY=Math.cos(age*17.2)*.55+Math.sin(age*33.1)*.45;
    settleGrip(dt,held);
    camera.position.set((reduced ? 0 : exit*.047)+tremor*driftX,
      (reduced ? 0 : exit*.028)+tremor*driftY*.75,VIEW_DISTANCE*(1-push+gripReturn.value*.62)+beat*.065);
    roll=reduced?0:-.014+exit*.009;
    camera.lookAt(0,0,0);
    camera.rotateZ(roll);
    const letterFade = reduced ? smooth(age,0,INTRO_TIMING.reducedReveal) : 1;
    word.group.visible = age >= (reduced ? 0 : 1.78);
    const followSpeed = held ? 21 : 16;
    const dragWeight = held ? .28+.72*smooth(charge,.06,.86) : 0;
    // Let a moving grip flex the word briefly, then settle through the same springs.
    tilt(yaw, reduced ? 0 : pointer.x*.101+dragWeight*.023*drag.x, followSpeed, dt);
    tilt(pitch, reduced ? 0 : -pointer.y*.071-dragWeight*.019*drag.y, followSpeed, dt);
    stars.material.uniforms.uParallax.value.set(-yaw.value*.34,pitch.value*.27);
    const portrait = isPortrait();
    word.group.rotation.set((portrait?-.085:-.065)+pitch.value+gripReturn.value*2.65,(portrait?-.278:-.166)+yaw.value,0);
    interaction?.update(age,dt,canCharge()&&!held&&charge<.08);
    const reflectionTime = reduced ? 4.2 : age;
    shot.environmentRotation.set(.03, -.26 + smooth(reflectionTime,2.5,6.8)*.74, -.12);
    flash.material.uniforms.uFlash.value = reduced || sinceExit < 0 ? 0 : .94*Math.exp(-sinceExit/.022);
    flash.visible = flash.material.uniforms.uFlash.value > .003;
    wobble = 0;
    for (const [index, letter] of word.letters.entries()) {
      const hit = age - letter.start - INTRO_TIMING.letterImpact;
      letter.reveal.value = reduced ? 1 : smooth(age,letter.start,letter.start+INTRO_TIMING.letterReveal);
      if (reduced) {
        letter.mesh.material.transparent = letterFade < 1;
        letter.mesh.material.opacity = letterFade;
      }
      const kick = reduced || hit < 0 ? 0 : .08*Math.exp(-hit*14)*Math.cos(hit*27);
      if (!reduced && hit >= 0 && impacts === index) {
        impacts++;
        options.cue({kind:'forge',letter:index});
      }
      wobble += kick;
      letter.mesh.visible = letter.reveal.value > .001;
      const dip=interaction?.pose(index,dt)??0;
      letter.mesh.position.y = letter.restY + (reduced ? 0 : .005*word.height*Math.sin(age*1.256+index*.82))+dip;
      letter.mesh.scale.setScalar(1+kick+beat*.024);
      letter.heat.value = (heat + .048*beat) * (reduced ? .91 : 1);
      letter.time.value = reduced ? 0 : age;
    }
    camera.position.y += wobble*.12;
    camera.updateProjectionMatrix();
    trail.material.uniforms.uAge.value = reduced ? 5 : age;
    trail.material.uniforms.uHeat.value = reduced ? 0 : heat;
    trail.material.uniforms.uEmberWind.value.copy(drag).multiplyScalar(held ? .29 : 0);
    trail.visible = !reduced;
    if (bloom) {
      bloom.strength = .40+.12*heat;
      bloom.threshold = 1.02+.76*heat;
    }
    host.dataset.introTime = age.toFixed(3);
    host.toggleAttribute('data-intro-interactive',canCharge());
  }
  function start() {
    if (typeface && word?.low !== requestedLow) {
      stop();
      buildTitle(typeface, requestedLow);
    }
    prepareReleaseTextures();
    age = heat = wobble = 0;
    audioLeadRemaining = INTRO_TIMING.audioLeadAllowance;
    squeeze = 0;
    chargedAge = -1;
    impacts = 0;
    courier?.reset();
    interaction?.reset();
    contact.strength.value = 0;
    yaw.value = yaw.velocity = pitch.value = pitch.velocity = 0;
    gripReturn.value = gripReturn.velocity = 0;
    active = true;
    options.cue({kind:'enter'});
    delete host.dataset.introTime;
    host.removeAttribute('data-intro-interactive');
  }
  function stop() {
    active = false;
    courier?.reset();
    interaction?.reset();
    indicator?.style.removeProperty('--live-charge');
    indicator = null;
    indicatedCharge = 0;
    host.removeAttribute('data-intro-interactive');
    bloom?.dispose(); optics?.streak.dispose(); output?.dispose(); composer?.dispose();
    bloom = output = composer = undefined;
    optics = undefined;
    width = height = ratio = 0;
  }
  function ensureComposer(low: boolean) {
    if (composer) return composer;
    // One HDR chain for both the loading draw and the visible title.
    composer = new EffectComposer(renderer);
    bloom = new AdventureBloomPass(new THREE.Vector2(1,1), .40, .4, 1.02);
    // The two widest blurs contribute little to the title and can output NaNs
    // on Metal. Keeping the three local layers preserves bevels and sparks.
    const weights = [1, .67, .26];
    bloom.nMips = weights.length;
    bloom.bloomTintColors.length = bloom.nMips;
    const composite = bloom.compositeMaterial;
    composite.defines.NUM_MIPS = bloom.nMips;
    composite.uniforms.bloomFactors.value = composite.uniforms.bloomFactors.value.slice(0, bloom.nMips);
    const highlights = weights.map((weight, layer) =>
      `${weight.toFixed(2)} * lerpBloomFactor(bloomFactors[${layer}]) * bloomTintColors[${layer}] *
      finiteHighlight(texture2D(blurTexture${layer + 1}, vUv).rgb)`);
    composite.fragmentShader = composite.fragmentShader
      .replace('void main()', `
        vec3 finiteHighlight(vec3 highlight) {
          // A non-finite blur sample must not erase the underlying metal.
          return any(isnan(highlight)) || any(isinf(highlight)) ? vec3(0.) : highlight;
        }
        void main()
      `)
      .replace(/vec3 bloom = 3\.0 \* bloomStrength \* \([\s\S]*?\);/,
        `vec3 bloom = 3.0 * bloomStrength * (${highlights.join(' + ')});`);
    if (low || reduced) output = new OutputPass();
    else {
      // The optics already sample the HDR title. Add the three bloom levels
      // there and render straight to the display without a fullscreen blend.
      bloom.setOutputComposite(true);
      bloom.setPairedBlur(true);
      optics = createMetalOptics(bloom.renderTargetBright.texture,bloom.getBloomTexture());
      output = optics.output;
    }
    composer.addPass(new RenderPass(shot,camera));
    composer.addPass(bloom);
    if (optics) composer.addPass(optics.streak);
    composer.addPass(output);
    return composer;
  }
  function warmTitle() {
    if (!word) return;
    if (!studio) {
      studio = studioLight(renderer);
      shot.environment = studio.texture;
    }
    const pipeline = ensureComposer(word.low);
    pipeline.setPixelRatio(1);
    pipeline.setSize(4,4);
    pipeline.renderToScreen = false;
    camera.position.set(0,0,VIEW_DISTANCE);
    camera.lookAt(0,0,0);
    for (const letter of word.letters) letter.reveal.value = 1;
    if (optics) optics.streak.enabled = true;
    try {
      // The visible courier adds a point-light program variant. Draw both
      // while the entry is preparing, before the first letter and fade.
      if (courier && !word.low) {
        courier.update(2.35,1);
        pipeline.render(0);
      }
      courier?.reset();
      pipeline.render(0);
    } finally {
      courier?.reset();
      for (const letter of word.letters) letter.reveal.value = 0;
      if (optics) optics.streak.enabled = false;
      pipeline.renderToScreen = true;
    }
    prepareReleaseTextures();
  }
  function prepareReleaseTextures() {
    if (!prewarmRelease || !word || preparedRelease) return;
    preparedRelease = createReleaseTextures(word.samples.length);
    for (const texture of [preparedRelease.positions, preparedRelease.normals]) {
      texture.needsUpdate = true;
      renderer.initTexture(texture);
    }
  }
  function render(delta: number) {
    if (!word || !trail || !active) return false;
    const exposure = renderer.toneMappingExposure;
    try {
      renderer.toneMappingExposure = 1.03*(1-.16*squeeze);
      if (!studio && (reduced || age >= .20)) {
        studio = studioLight(renderer);
        shot.environment = studio.texture;
      }
      const pipeline = ensureComposer(word.low);
      const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
      const effectsRatio = options.effectPixelRatio?.() ?? renderer.getPixelRatio();
      const dpr = word.low ? Math.min(w<h?1.75:1.25,effectsRatio) : effectsRatio;
      if (w!==width || h!==height || dpr!==ratio) {
        width=w; height=h; ratio=dpr;
        camera.aspect = w/h;
        camera.updateProjectionMatrix();
        stars.material.uniforms.uViewport.value.set(w,h);
        trail.material.uniforms.uDpr.value=dpr;
        interaction?.setPixelRatio(dpr);
        pipeline.setPixelRatio(dpr);
        pipeline.setSize(w,h);
      }
      layoutWord();
      interaction?.projectGrip(contact.point.value);
      const shipPosition=courier?.update(age,word.group.scale.x);
      if (courier&&shipPosition) {
        const sinceExit=age-INTRO_TIMING.warpExit;
        const follow=.10*smooth(sinceExit,.09,.42)*(1-smooth(sinceExit,.58,1.32));
        if(follow>.001){
          camera.lookAt(courierFocus.copy(shipPosition).multiplyScalar(follow));
          camera.rotateZ(roll);
        }
        camera.updateMatrixWorld();
        options.followFlyby(courier.nozzlePosition(projectedCourier).project(camera).x);
      }
      if (optics) {
        const {streak,uniforms}=optics;
        uniforms.uTitleHeat.value=heat;
        uniforms.uTitleAge.value=age;
        uniforms.uLensSweep.value=smooth(age,3.19,3.65)*(1-smooth(age,5.63,6.60))*(1-smooth(heat,.09,.31));
        uniforms.uTitleSweepX.value=introShimmerPan(age)*.5+.5;
        streak.enabled=uniforms.uLensSweep.value>.004;
        if (uniforms.uTitleHeat.value>.24 || streak.enabled) {
          const rect=uniforms.uTitleRect.value;
          rect.set(Infinity,Infinity,-Infinity,-Infinity);
          word.group.updateMatrixWorld(true);
          camera.updateMatrixWorld();
          for(const x of [-.5,.5]) for(const y of [-.5,.5]){
            projectedTitle.set(word.width*x,word.height*y,.14)
              .applyMatrix4(word.group.matrixWorld).project(camera).multiplyScalar(.5).addScalar(.5);
            rect.x=Math.min(rect.x,projectedTitle.x);rect.y=Math.min(rect.y,projectedTitle.y);
            rect.z=Math.max(rect.z,projectedTitle.x);rect.w=Math.max(rect.w,projectedTitle.y);
          }
          uniforms.uTitleViewport.value.set(w,h);
        }
      }
      pipeline.render(delta);
      return true;
    } finally {
      renderer.toneMappingExposure = exposure;
    }
  }
  let squeeze = 0;
  function layoutWord() {
    if (!word) return;
    const portrait=isPortrait();
    const orientation = portrait ? 1 : 0;
    if (portraitTitle.value !== orientation) {
      portraitTitle.value = orientation;
      for (const letter of word.letters) letter.mesh.material.needsUpdate = true;
    }
    const depth=portrait?camera.position.z:VIEW_DISTANCE;
    const screenWidth=2*depth*Math.tan(THREE.MathUtils.degToRad(25))*camera.aspect;
    const scale=screenWidth*(portrait?.82:.72)/word.width*(1-.03*squeeze);
    word.group.scale.set(scale,scale*(portrait?1.54:1),scale*(portrait?1.98:1));
    if(portrait){
      // Keep at least nine percent clear on either side after perspective and tilt.
      camera.updateMatrixWorld();
      word.group.updateMatrix();
      let edge=0;
      for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.145,.145]){
        projectedTitle.set(word.width*x,word.height*y,z).applyMatrix4(word.group.matrix).project(camera);
        edge=Math.max(edge,Math.abs(projectedTitle.x));
      }
      word.group.scale.multiplyScalar(Math.min(1,.812/Math.max(.01,edge)));
    }
    if (trail) trail.material.uniforms.uPathScale.value=word.group.scale.x;
  }
  function prepareRelease(amount: number) {
    squeeze=reduced ? 0 : amount;
    layoutWord();
  }
  const point = new THREE.Vector3(), normal = new THREE.Vector3();
  const tremorDirection = new THREE.Vector3(.44,.74,.31);
  const transform = new THREE.Matrix4(), flightTransform = new THREE.Matrix4(), projectionScale = new THREE.Matrix4();
  const normalTransform = new THREE.Matrix3();
  const base = new THREE.Vector3();
  function release(targetCamera: THREE.PerspectiveCamera): MetalRelease | undefined {
    if (!word) return;
    word.group.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    targetCamera.updateMatrixWorld(true);
    const textures = preparedRelease ?? createReleaseTextures(word.samples.length);
    // The particle transition now owns both textures and frees them on reset.
    preparedRelease = undefined;
    const positions = textures.positions.image.data as Float32Array;
    const normals = textures.normals.image.data as Float32Array;
    const baseDepth = -base.set(0,0,0).applyMatrix4(targetCamera.matrixWorldInverse).z;
    const oldTangent = Math.tan(THREE.MathUtils.degToRad(targetCamera.fov*.5));
    const newTangent = Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
    const scaleX = (oldTangent*targetCamera.aspect)/(newTangent*camera.aspect);
    const scaleY = oldTangent/newTangent;
    const depthScale = baseDepth / camera.position.z;
    projectionScale.makeScale(scaleX*depthScale,scaleY*depthScale,depthScale);
    flightTransform.multiplyMatrices(targetCamera.matrixWorld,projectionScale).multiply(camera.matrixWorldInverse);
    let lastLetter = -1;
    let sineDisplacement = 0, cosineDisplacement = 0;
    for (const [index,sample] of word.samples.entries()) {
      const letter = word.letters[sample.letter];
      if (sample.letter !== lastLetter) {
        lastLetter = sample.letter;
        transform.multiplyMatrices(flightTransform,letter.mesh.matrixWorld);
        // Portrait letters have separate width, height and depth scales.
        normalTransform.getNormalMatrix(transform);
        const amplitude = .006 * letter.height * letter.heat.value**2;
        const phase = letter.time.value * 103;
        sineDisplacement = amplitude * Math.sin(phase);
        cosineDisplacement = amplitude * Math.cos(phase);
      }
      point.copy(sample.point).sub(letter.mesh.position);
      point.y += letter.mesh.position.y-letter.restY;
      point.addScaledVector(tremorDirection,
        sineDisplacement * sample.tremorCos + cosineDisplacement * sample.tremorSin);
      point.applyMatrix4(transform);
      normal.copy(sample.normal).applyNormalMatrix(normalTransform);
      point.toArray(positions,index*4);
      normal.toArray(normals,index*4);
    }
    textures.positions.needsUpdate = true;
    textures.normals.needsUpdate = true;
    return textures;
  }
  return {
    ready, start, stop, frame, render, release, prepareRelease,
    setLow(low: boolean) { requestedLow = low; },
    canCharge,
    releaseGrip(strength:number, pan:number) {
      interaction?.cancel();
      if(!reduced){
        gripReturn.velocity=strength*.66;
        yaw.velocity-=.42*strength*pan;
      }
    },
    moveCursor(point:THREE.Vector2,sweep:boolean){if(active)interaction?.move(point,sweep&&canCharge());},
    leaveCursor(){interaction?.leave();},
    pressLetter(point:THREE.Vector2){interaction?.press(point);},
    strikeLetter(point:THREE.Vector2){return interaction?.tap(point)??false;},
    previewStrike(letter:number){
      if(!canCharge())return;
      layoutWord();
      interaction?.previewStrike(letter,letter===0?-.60:letter===2?-.22:.65);
    },
    cancelStrike(){interaction?.cancel();},
    dispose() {
      disposed=true;
      typefaceRequest.abort();
      stop();
      shot.environment = null;
      studio?.dispose();
      studio = undefined;
      disposeTitle();
      typeface = undefined;
      delete host.dataset.introTime;
      shot.traverse(node => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
          node.geometry.dispose();
          (node.material as THREE.Material).dispose();
        }
      });
    },
  };
}
