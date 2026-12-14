import {unpackLandscape, type LandscapeBuffers} from './landscape-buffers';
import * as THREE from 'three';
import type {RenderItem} from 'three/src/renderers/webgl/WebGLRenderLists.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import type {Pass} from 'three/addons/postprocessing/Pass.js';
import {AdventureScenePass, supportsPackedSceneColor} from './scene-pass';
import {RidgeHandoffPass, PROLOGUE_SKY_LAYER, RIDGE_HANDOFF_REVEAL_END} from './ridge-handoff-pass';
import {AdventureBloomPass} from './bloom-pass';
import {AdventureBloomOutputPass} from './bloom-output-pass';
import {NativeTemporalResolve} from './native-temporal-resolve';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
import {installValleyAtmosphere} from './atmosphere';
import {installDisplayGrade} from './grade-pass';
import {attachExpeditionGear} from './explorer-gear';
import {ADVENTURE_SKY_FRAGMENT,VALLEY_SUN_POSITION} from './prologue-sky';
import {createPrologue, type PrologueController} from './prologue';
import {prologueParticleCount} from './formation';
import {landmarkEcho} from './landmark-sound';
import {BEACON_BROADCAST_TIME, BEACON_RELAY_TIMES, BEACON_STORIES, inFirstSignalRange} from './beacon-story';
import {FLIGHT,LOOKOUT,LOOKOUT_PILLARS,nextObjective} from './navigation';
import {WAYFINDER_POSITION} from './trail-wayfinder';
import {createAdventureAudio} from './audio-mixer';
import {createIntroImpactPass} from './intro-impact-pass';
import {INTRO_TRANSIT} from './intro-timeline';
import {BASIN_INSET,createWalkingHeight} from './basin-height';
import {PLACES,SPAWN,stationInRange,beaconCollisionCylinders,terrainHeight,SOLIDS,WORLD_RADIUS,type PlaceId} from './terrain';
import {LOCOMOTION_CONSTANTS,stepLocomotion} from './locomotion';
import {airborneStrideRate,createExplorerAnimationBlend,createExplorerFooting,crossedFootstrike,explorerBone,gaitSpeed,gaitTimeScale,gaitTurnScale,isGait,transferGaitPhase} from './explorer-gait';
import {ValleyFlight,stationApproach,STATION_HEADING,TAKEOFF} from './flight';
import {rigStarwing} from './starwing';
import {createRidingPose} from './riding-pose';
import {WALK_CAMERA,PROLOGUE_FOV,FINALE_ANCHOR,finaleComposition,setWalkEye,setWalkAim} from './camera-config';
import {CAMERA_VISIBLE_DISTANCE,cameraClearanceFraction,cameraAvatarVisibility,perchAngle,recoverCameraBoom,recoverShortCameraBoom} from './camera-clearance';
import {createPerformanceStats} from './performance';
import {createFrameProfiler} from './frame-profiler';
import {createTransitionProfile} from './transition-profile';
import {prepareScene} from './scene-preparation';
import {compileScene} from './compile-scene';
import {loadLandscapeEnvironment} from './landscape-environment';
import {collectStartupTextures} from './startup-textures';
import {collectStartupGeometry,createGeometryUploader} from './startup-geometry';
import {createTextureUploadQueue} from './texture-upload-queue';
import {createTextureAlphaPacker, type TextureAlphaPacker} from './pack-texture-alpha';
import {createAdventureFrameNotifier} from './frame-notification';
import {createStaticShadowCache} from './shadow-cache';
import {isQualityMode,sampleQuality,usesHighQuality,type QualityMode,type QualityState} from './quality';
import {createLoadingDiagnostics} from './loading-diagnostics';
import {createLoadingWatchdog} from './loading-watchdog';
import {intersectSurveyTerrain} from './survey-ray';
import {beginExplorePointer,endExplorePointer,moveExplorePointer,EXPLORE_TAP_MAX_DISTANCE,type ExplorePointerGesture} from './explore-tap';
import {SONAR_SURFACE_FRAGMENT} from './sonar-surface';
import {installPointLightCulling} from './point-light-culling';
import {advanceSonarEcho,createSonarEcho,resetSonarEcho,scheduleSonarEcho,sonarEchoOpacity,sonarEchoRadius} from './sonar-echo';
import {advanceSonarDiscoveries,scheduleSonarDiscoveries,SONAR_SPEED} from './sonar-discovery';
import {advanceSonarPulses,createSonarPulses,emitSonarPulse,resetSonarPulses,sonarCrestOpacity,SONAR_COOLDOWN,SONAR_MAX_PULSES,SONAR_PULSE_LIFETIME} from './sonar-pulses';
import {createStationInspection,type ArchiveStation} from './station-inspection';
import {advanceJourney,createJourney,journeyDone,planJourneyClearance,sampleJourney,type JourneyState} from './journey';
import type {GroundView} from '../state/progress';
import type {AdventureControls,AdventureOptions,AdventureFrame,OpeningPointer} from './types';

const clamp=THREE.MathUtils.clamp;
// A restrained three-note identity carried from the name into the land.  The
// individual landmark signatures remain authored in landmark-sound.ts; this
// interval is the shared thread that lets the three arrivals belong to one
// story instead of sounding like unrelated UI effects.
const CAMERA_RETURN_SECONDS = .42;
const SCENE_COMPILE_WAIT_MS = 3_000;
type PreparedWebGLProgram = {getUniforms?: () => unknown};
const DISTANT_MOUNTAIN_DRAW_ORDER = 91;
const SMOOTH_SCENE_SCALE = 2 / 3;
const AUTO_STARFLOW_SCENE_SCALE = .80;
const AUTO_PRESENTATION_SCALE = 1.25;
// The preceding star flight already uses this raster. Keep its color and
// bloom targets allocated when the first cliffs enter the view.
const AUTO_RIDGE_SCENE_SCALE = .82;
const AUTO_CANOPY_SCENE_SCALE = .85;
const AUTO_WALK_SCENE_SCALE = 1.125;
const ARRIVAL_BLOOM_DAYLIGHT_END = .39;

// Three sorts on its runtime material id, which the public Material type omits.
type OpaqueRenderItem = RenderItem & {material:RenderItem['material'] & {readonly id:number}};

function compareOpaqueDepth(a:OpaqueRenderItem,b:OpaqueRenderItem) {
 const aOrder=a.object.name==='MountainSurface'?Math.max(a.renderOrder,DISTANT_MOUNTAIN_DRAW_ORDER):a.renderOrder;
 const bOrder=b.object.name==='MountainSurface'?Math.max(b.renderOrder,DISTANT_MOUNTAIN_DRAW_ORDER):b.renderOrder;
 return a.groupOrder-b.groupOrder || aOrder-bOrder || a.z-b.z ||
  a.material.id-b.material.id || a.materialVariant-b.materialVariant || a.id-b.id;
}

// Height- and sun-aware air for every stock material. Patched before the first
// program compiles, so the whole valley shares one aerial perspective.
installValleyAtmosphere();

function createAdventureRenderer() {
 // Antialias the scene in the compositor, without multisampling its output triangle.
 const renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
 // Cache the hardware limit before the title queues GPU work. A first
 // getParameter in the model loader can otherwise wait for those draws.
 renderer.capabilities.getMaxAnisotropy();
 return renderer;
}

export function mountAdventure(host:HTMLElement,options:AdventureOptions,buffers?:LandscapeBuffers|Promise<LandscapeBuffers|undefined>):AdventureControls {
 let disposed=false,ready=false,nameReady=false,paused=false,hidden=document.hidden,fatal=false;
 const development=process.env.NODE_ENV==='development';
 const previewParams=development?new URLSearchParams(location.search):null;
 let previewRequested=Boolean(previewParams?.has('intro-t')||previewParams?.has('intro-speed'));
 let previewLoading=false,previewing=false;
 let introPreview:ReturnType<typeof import('./intro-preview').createIntroPreview>|undefined;
 const debug=new URLSearchParams(location.search).has('debug'),perf=createPerformanceStats();let perfTick=0;
 const transitionProfile=debug&&new URLSearchParams(location.search).has('trace')?createTransitionProfile():undefined;
 let transitionPhase='loading',transitionProgress=0,worldReveal=0;
 let openingDraws=0;
 let drewCoveredTitle=false;
 const preparationAbort=new AbortController();
 let preparationPromise:Promise<void>|undefined;
 let textureUploads:ReturnType<typeof createTextureUploadQueue>|undefined;
 const loadDiagnostics=debug?createLoadingDiagnostics(snapshot=>{host.dataset.loadingDiagnostics=JSON.stringify(snapshot);}):undefined;
 loadDiagnostics?.mark('renderer');
 let mode:AdventureFrame['mode']='title';
 let prologue:PrologueController|undefined;
 let renderer:THREE.WebGLRenderer;
 try { renderer=createAdventureRenderer(); }
 catch {loadDiagnostics?.mark('webgl-unavailable');loadDiagnostics?.close();options.onFatal('WebGL unavailable');return emptyControls();}
 // GPU timestamp queries are opt-in so ordinary frame-rate QA is not perturbed.
 const frameProfiler=debug&&new URLSearchParams(location.search).has('profile')?createFrameProfiler(renderer.getContext()):undefined;
 const requestedProfileStage=debug?new URLSearchParams(location.search).get('profile'):null;
 const profileStage=requestedProfileStage==='scene'||requestedProfileStage==='bloom'||requestedProfileStage==='output'?requestedProfileStage:null;
 const mobile=matchMedia('(pointer: coarse)').matches||host.clientWidth<700;
 // Reading shader logs on the first draw forces a GPU round trip, even
 // after parallel compilation. Keep those checks in development and QA.
 renderer.debug.checkShaderErrors=development||debug||mobile;
 const maxDpr=mobile && host.clientWidth <= 480 ? 1.75 : 1.5;
 let qualityMode:QualityMode=options.initialQuality??'auto';
 if(!options.initialQuality){
  try{const saved=localStorage.getItem('zackshi.quality');if(isQualityMode(saved))qualityMode=saved;}catch{}
 }
 const desktopAuto=()=>!mobile&&qualityMode==='auto';
 const autoArrival=()=>desktopAuto()&&mode==='prologue'&&transitionPhase==='transit';
 const useStableAutoBuffer=!(debug&&new URLSearchParams(location.search).get('flight-buffer')==='reference');
 const useWalkReconstruction=!(debug&&new URLSearchParams(location.search).get('walk-resolution')==='native');
 const legacyArrivalBloom=debug&&new URLSearchParams(location.search).get('arrival-bloom')==='legacy';
 const fastArrivalHalo=!(debug&&new URLSearchParams(location.search).get('arrival-halo')==='reference');
 const fixedForestRaster=!(debug&&new URLSearchParams(location.search).get('arrival-raster')==='reference');
 const edgeAwareForest=!(debug&&new URLSearchParams(location.search).get('arrival-resolve')==='cubic');
 const dawnGrainFastPath=!(debug&&new URLSearchParams(location.search).get('dawn-grains')==='reference');
 const fixedArrivalShadowCadence=debug&&new URLSearchParams(location.search).get('arrival-shadow')==='reference';
 let arrivalShadowAge=0,arrivalShadowHolds=0,previousCanopyShadow=false;
 const analyticStarFlow=()=>autoArrival()&&bloomOutput.enabled&&worldReveal===0&&transitionProgress>=INTRO_TRANSIT.ribbons;
 const reconstructArrival=()=>autoArrival()&&openingSky.value.y>.62&&bloomOutput.enabled;
 const useArrivalTerrainTiles=!(debug&&new URLSearchParams(location.search).get('arrival-tiles')==='reference');
 const reconstructWalk=(ratio=renderer.getPixelRatio())=>ratio>AUTO_WALK_SCENE_SCALE
  &&useWalkReconstruction&&desktopAuto()&&mode==='explore'&&bloomOutput.enabled;
 // In desktop Auto, frame rate changes the offscreen render scale only.
 // Resizing the display buffer mid-transition clears its current frame.
 const stableAutoBuffer=()=>desktopAuto()&&useStableAutoBuffer;
 const presentationRatio=(ratio:number)=>stableAutoBuffer()
  ?Math.min(AUTO_PRESENTATION_SCALE,devicePixelRatio)
  :reconstructArrival()?Math.min(AUTO_PRESENTATION_SCALE,ratio):ratio;
 const effectPixelRatio=()=>stableAutoBuffer()&&!reconstructArrival()?qualityState.ratio:renderer.getPixelRatio();
 const wantsFXAA=()=>!usesHighQuality(qualityMode)&&!reconstructArrival()&&!reconstructWalk()&&!analyticStarFlow();
 function startingQuality(mode:QualityMode):QualityState {
  const ceiling=usesHighQuality(mode)?2:mode==='low'?(mobile?.85:1):maxDpr;
  return {ratio:Math.min(devicePixelRatio,ceiling),slowSeconds:0,fastSeconds:0,particleScale:1,particleSlowSeconds:0,particleFastSeconds:0};
 }
 let qualityState=startingQuality(qualityMode);
 let qualityElapsed=0;
 renderer.setDrawingBufferSize(host.clientWidth,host.clientHeight,presentationRatio(qualityState.ratio));
 renderer.info.autoReset=false;
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 renderer.toneMappingExposure=.98;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
 renderer.domElement.setAttribute('aria-label',options.locale==='zh'?'可自由探索的三维世界':'An explorable three-dimensional world');
 renderer.domElement.style.touchAction='none';
 host.appendChild(renderer.domElement);
 const scene=new THREE.Scene();scene.background=new THREE.Color('#647f95');
 // Keep the inner shelves clear and let the far peaks merge into blue air.
 const basinHaze=new THREE.Color('#9ed0dd'), sunlitHaze=new THREE.Color('#f1d8b5');
 const mist=new THREE.FogExp2(basinHaze,.00465);scene.fog=mist;
 const camera=new THREE.PerspectiveCamera(52,host.clientWidth/host.clientHeight,.12,1300);
 const hemi=new THREE.HemisphereLight('#e4f8ff','#718257',1.86);scene.add(hemi);
 // Raking light separates the faces of the distant ridges. The front of the
 // arch and the explorer receive cooler bounce from the open valley.
 const sun=new THREE.DirectionalLight('#ffe5af',5.18);sun.position.set(...VALLEY_SUN_POSITION);sun.castShadow=true;
 sun.shadow.mapSize.set(mobile?1024:2048,mobile?1024:2048);
 Object.assign(sun.shadow.camera,{left:-54,right:54,top:54,bottom:-54,near:1,far:160});
 sun.shadow.normalBias=.055;sun.shadow.bias=-.00015;sun.shadow.radius=3;scene.add(sun);
 const shadowParams=debug?new URLSearchParams(location.search):null;
 const skipEmptyShadowMarker=!(shadowParams?.get('shadow-marker')==='reference');
 const skipTinyShadowColorPass=!(shadowParams?.get('shadow-bake')==='reference');
 // ANGLE may otherwise wait until presentation to dispatch a large burst of
 // valley draws. Flush without waiting so the GPU can begin the next batch
 // while Three prepares subsequent objects and the sky compositor.
 const submitGeometry=renderer.renderBufferDirect;
 const graphics=renderer.getContext();
 let arrivalDraws=0;
 renderer.renderBufferDirect=function(view,drawScene,geometry,material,object,group){
  submitGeometry.call(this,view,drawScene,geometry,material,object,group);
  if(autoArrival() && drawScene===scene && view instanceof THREE.PerspectiveCamera){
   arrivalDraws++;
   if(arrivalDraws===1 || arrivalDraws%64===0)graphics.flush();
  }
 };
 const shadowCache=createStaticShadowCache(renderer,scene,sun,skipEmptyShadowMarker,skipTinyShadowColorPass);
 const useShadowCache=!(debug&&new URLSearchParams(location.search).get('shadows')==='live');
 const legacyMsaa=debug&&new URLSearchParams(location.search).get('msaa')==='legacy';
 const diagnosticNoMsaa=debug&&new URLSearchParams(location.search).get('msaa')==='off';
 const diagnosticPackedHDR=debug&&new URLSearchParams(location.search).get('hdr')==='packed';
 let packedSceneSupported: boolean | undefined = debug && new URLSearchParams(location.search).get('hdr') === 'rgba' ? false : undefined;
 const useDirectComposite=!(debug&&new URLSearchParams(location.search).get('post')==='copy')&&!legacyMsaa&&!diagnosticNoMsaa&&!diagnosticPackedHDR;
 const useCombinedOutput=useDirectComposite&&!(debug&&new URLSearchParams(location.search).get('output')==='separate');
 const useSingleSampleSky=useCombinedOutput&&!mobile&&!(debug&&new URLSearchParams(location.search).get('nightCoverage')==='multisample');
 let singleSampleSky=false;
 let skyHandoffTarget:THREE.WebGLRenderTarget|undefined;
 // Keep desktop High on the same pair of HDR buffers through the beacon
 // sequence. Opening coverage is handled separately during the descent.
 let temporalAvailable=false;
 let historyActive=false;
 const temporal=new NativeTemporalResolve();
 const useDeferredRidge=!(debug&&new URLSearchParams(location.search).get('ridgeComposite')==='separate');
 const useOverlapBudget=!(debug&&new URLSearchParams(location.search).get('ridge-overlap')==='legacy');
 const temporalInArrival=useDeferredRidge&&!(debug&&new URLSearchParams(location.search).get('arrivalAA')==='msaa');
 const preparingArrivalHistory=()=>temporalInArrival&&mode==='prologue'&&transitionPhase==='transit'&&transitionProgress>.48;
 const wantsTemporal=()=>mode==='explore'||mode==='finale'||preparingArrivalHistory();
 const grassCoverage=!(debug&&new URLSearchParams(location.search).get('grassEdges')==='original');
 const usePairedBlur=!(debug&&new URLSearchParams(location.search).get('blur')==='unpaired');
 const usePackedBloom=!(debug&&new URLSearchParams(location.search).get('bloomHdr')==='rgba');
 const fill=new THREE.DirectionalLight('#bcf2ff',.96);fill.position.set(28,30,48);scene.add(fill);
 const noonSky=hemi.color.clone(),noonGround=hemi.groundColor.clone(),noonFill=fill.color.clone();
 const duskSky=new THREE.Color('#8cafff'),cloudBounce=new THREE.Color('#839bc9'),auroraFill=new THREE.Color('#73dbfb');
 let studioEnvironment:THREE.WebGLRenderTarget|undefined;
 const openingSky={value:new THREE.Vector2()},skyReveal={value:1};
 const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{uOpening:openingSky,uReveal:skyReveal,uCanopyFlight:{value:0},uSummit:{value:0},uSpray:{value:0},uMist:{value:mist.color},uTime:{value:0},uSunDirection:{value:sun.position.clone().normalize()}},vertexShader:`varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:ADVENTURE_SKY_FRAGMENT});
 const sky=new THREE.Mesh(new THREE.SphereGeometry(700,40,24),skyMat);
 // Opaque terrain writes depth first, so hidden cloud pixels are rejected.
 // The sky still precedes all transparent particles and character surfaces.
 sky.layers.enable(PROLOGUE_SKY_LAYER);
 sky.renderOrder=debug&&new URLSearchParams(location.search).get('sky')==='early'?0:1000;scene.add(sky);
 const loadWatchdog=createLoadingWatchdog(reason=>{loadDiagnostics?.mark(`timeout-${reason}`);reportFatal(options.locale==='zh'?'场景加载超时，可以阅读文字版或重试探索。':'Scene loading timed out. Read the text edition or retry.');});
 const loadingManager=new THREE.LoadingManager();
 loadWatchdog.setHidden(hidden);
 loadWatchdog.attach(loadingManager,'shared');
 loadDiagnostics?.attach(loadingManager,'shared');
 const sharedAssetsReady=new Promise<void>(resolve=>{loadingManager.onLoad=()=>{loadDiagnostics?.mark('shared-ready');resolve();};});
 let landscapeEnvironment:THREE.DataTexture|undefined;
 const environmentTask='landscape-reflection';
 const usePrefilteredEnvironment=options.coveredTitle===true&&
  !(debug&&new URLSearchParams(location.search).get('environment')==='reference');
 const uploadCoveredEnvironment=usePrefilteredEnvironment&&!mobile&&
  !(debug&&new URLSearchParams(location.search).get('atlas-upload')==='reference');
 const unlitParticleProgram=options.coveredTitle===true&&
  !(debug&&new URLSearchParams(location.search).get('particle-program')==='reference');
 loadingManager.itemStart(environmentTask);
 void loadLandscapeEnvironment(loadingManager,preparationAbort.signal,usePrefilteredEnvironment).then(texture=>{
  if(disposed||fatal){texture.dispose();return;}
  landscapeEnvironment=texture;
  scene.environment=texture;scene.environmentIntensity=.26;scene.environmentRotation.y=1.2;
  if(uploadCoveredEnvironment&&mode==='title'&&!previewRequested&&!previewing&&
     texture.mapping===THREE.CubeUVReflectionMapping){
   try{renderer.initTexture(texture);}
   catch{loadDiagnostics?.mark('environment-upload-on-first-draw');}
  }
 },()=>{}).finally(()=>loadingManager.itemEnd(environmentTask));
 let heroLoad=0,worldLoad=0,lastLoad=.12;
 const reportLoad=()=>{if(disposed)return;lastLoad=Math.max(lastLoad,Math.min(.84,.12+heroLoad*.20+worldLoad*.52));prologue?.setLoading(lastLoad);options.onLoading(lastLoad);};
 const packGround = !(debug && new URLSearchParams(location.search).get('groundChannels') === 'separate');
 let groundChannels: 'waiting'|'pending'|'packed'|'original' = 'waiting';
 let groundPacker: TextureAlphaPacker | undefined;
 const textureMode=debug?new URLSearchParams(location.search).get('textures'):null;
 const skipUnusedMetalLighting=!(debug&&new URLSearchParams(location.search).get('dielectric-lighting')==='reference');
 const useBatchedWorldCompile=!(debug&&new URLSearchParams(location.search).get('world-compile')==='reference');
 const deferFirstSkyWarmup=!(debug&&new URLSearchParams(location.search).get('world-sky')==='reference');
 const stageShadowPrograms=!(debug&&new URLSearchParams(location.search).get('shadow-prepare')==='reference');
 const useArrivalFoothillLod=!(debug&&new URLSearchParams(location.search).get('foothill-lod')==='reference');
 const compressedTextures=renderer.extensions.has('WEBGL_compressed_texture_astc') ? {
   compact:!mobile&&!usesHighQuality(qualityMode),
   ground:!(debug&&new URLSearchParams(location.search).get('groundTextures')==='original'),
   rockScans:!(debug&&new URLSearchParams(location.search).get('scanTextures')==='original'),
 } : undefined;
 const pulseData=Array.from({length:SONAR_MAX_PULSES},()=>new THREE.Vector4(0,0,-1,0));
 type WorldBuilder=typeof import('./environment').buildEnvironment;
 type World=ReturnType<WorldBuilder>;
 let world:World|undefined;
 // Three invokes this after updating both matrices and before uploading
 // instance data. The archive camera and the walk use the same culling.
 scene.onBeforeRender=(_renderer,_scene,view)=>{
  if(!ready)return;
  const arrivalSize=useArrivalFoothillLod&&reconstructArrival()
   ? _renderer.getRenderTarget()?.height : undefined;
  const perceptualScale=arrivalSize!==undefined
   ? Math.max(.12,Math.sqrt(ridgeHandoff.worldContribution()*worldReveal)) : 1;
  // Apply the same screen-space test to the freely moving exploration camera.
  const raster = desktopAuto() && mode==='explore' ? _renderer.getRenderTarget()?.height : undefined;
  world?.prepareView(view,desktopAuto(),arrivalSize===undefined?raster:arrivalSize*perceptualScale);
 };
 let fullQualityRequested=false;
 let fullQualityStarted=false;
 function requestFullQuality(){
  // Bootstrap textures are enough for the title/prologue. Do not spend the
  // full-resolution download until the visitor has actually chosen the land.
  fullQualityRequested=true;
  if(textureMode==='bootstrap'||fullQualityStarted||disposed||fatal||!ready||!world)return;
  // Without ASTC, Auto would fetch 27 MB of 2K originals. Keep the resident
  // terrain maps until an HD preset is selected. Carved stone is independent.
  if(!mobile&&textureMode!=='full'&&(qualityMode==='low'||(qualityMode==='auto'&&!compressedTextures))){
   world.loadShrineRelief();
   return;
  }
  fullQualityStarted=true;
  if(packGround)groundPacker=createTextureAlphaPacker(renderer.getContext());
  const fullQualityPromise=world.startFullQuality();
  void fullQualityPromise.then(stream=>{
   if(disposed)return;
   groundChannels=groundPacker&&stream.state==='full'?'pending':'original';
   if(groundChannels==='original'){groundPacker?.dispose();groundPacker=undefined;}
  },()=>{groundPacker?.dispose();groundPacker=undefined;groundChannels='original';});
 }
 // Keep locomotion, camera recovery and journey clearance on the same authored
 // footprint. VirtualPad is a capsule, represented as overlapping cylinders so
 // the existing circular obstacle solver never creates a broad air wall.
 const walls=SOLIDS.flatMap(solid=>{
   const height=terrainHeight(solid.x,solid.z)+solid.height;
   return beaconCollisionCylinders(solid).map(cylinder=>({...cylinder,height}));
 });
 const allSolids=[...walls];
 const installWorld=async(buildEnvironment:WorldBuilder,prepared?:LandscapeBuffers)=>{
  if(disposed||fatal||world)return;
  const installed=buildEnvironment(scene,value=>{worldLoad=value;reportLoad();},manager=>{loadWatchdog.attach(manager,'world');loadDiagnostics?.attach(manager,'world');},{pulseData,wildlifeObstacles:allSolids,prepared:prepared?unpackLandscape(prepared):undefined,progressiveTextures:textureMode!=='full',preferBitmap:!(debug&&new URLSearchParams(location.search).get('images')==='html'),compressedTextures,skipUnusedMetalLighting,onTextureStreaming:debug?snapshot=>{host.dataset.textureStreaming=JSON.stringify(snapshot);}:undefined});
  world=installed;
  player.position.y=playerGround(player.position.x,player.position.z);
  installed.setReveal(worldReveal);
  const basin=installed.basinGeometry;
  scanGeo.setAttribute('position',new THREE.BufferAttribute(basin.getAttribute('position').array,3));
  scanGeo.setIndex(new THREE.BufferAttribute(basin.index!.array,1));
  scanRows=basin.parameters.heightSegments;indicesPerRow=basin.parameters.widthSegments*6;metresPerRow=basin.parameters.height/scanRows;
  if(prologue)prologue.attachFormation(installed.formationTargets(prologueParticleCount(mobile)));
  if(model)model.traverse(object=>{if(object instanceof THREE.Mesh)for(const material of (Array.isArray(object.material)?object.material:[object.material]))installed.registerExplorerMaterial(material);});
  await installed.ready;
  if(disposed||fatal)return;
  allSolids.push(...installed.colliders,...LOOKOUT_PILLARS);
  loadWatchdog.progress('world-installed',1);
  loadDiagnostics?.mark('world-ready');
 };
 // Load the valley separately so the name renderer can start without its
 // construction code. The existing landscape and hero gates still own entry.
 const worldModule=import('./environment').catch(()=>{
  throw new Error(options.locale==='zh'
   ?'山谷暂时无法载入。可以先阅读作品，再重试探索。'
   :'The valley could not load. You can read the projects and retry the expedition.');
 });
 const worldReadyPromise=Promise.all([buffers,worldModule])
  .then(([prepared,{buildEnvironment}])=>installWorld(buildEnvironment,prepared));
 // Keep the rejection observed even if the hero request is slower than the
 // landscape worker; the readiness gate still receives the original promise.
 void worldReadyPromise.catch(error=>{
  if(!disposed&&!fatal)reportFatal(error instanceof Error?error.message:'Failed to prepare the valley');
 });
 const composer=new EffectComposer(renderer),scenePass=new AdventureScenePass(scene,camera,diagnosticPackedHDR);composer.addPass(scenePass);
 let scenePixelRatio=renderer.getPixelRatio();
 const ridgeHandoff=new RidgeHandoffPass(scene,camera);ridgeHandoff.addSkySource(sky);composer.addPass(ridgeHandoff);
 const detailCenter=new THREE.Vector3();
 const drawUnderSky=(draw:()=>void)=>{
  const contribution=Math.min(1,4*ridgeHandoff.worldContribution()*worldReveal);
  if(!reconstructArrival()||contribution>=.45){draw();return;}
  const pixelsPerRadian=(renderer.getRenderTarget()?.height??host.clientHeight)*scenePass.camera.projectionMatrix.elements[5];
  const submit=renderer.renderBufferDirect;
  renderer.renderBufferDirect=function(view,scene,geometry,material,object,group){
   if(view===scenePass.camera&&object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh)
    && !(object instanceof THREE.SkinnedMesh)&&material instanceof THREE.MeshStandardMaterial
    && !material.transparent && !material.emissive.getHex() && geometry.boundingSphere){
    const sphere=geometry.boundingSphere;
    detailCenter.copy(sphere.center).applyMatrix4(object.matrixWorld).applyMatrix4(view.matrixWorldInverse);
    const r=sphere.radius*object.matrixWorld.getMaxScaleOnAxis();
    const near=-detailCenter.z-r;
    if(near>0 && r*pixelsPerRadian*contribution<.6*near)return;
   }
   return submit.call(this,view,scene,geometry,material,object,group);
  };
  try{draw();}finally{renderer.renderBufferDirect=submit;}
 };
 const drawWorld=scenePass.render.bind(scenePass);
 scenePass.render=(...args)=>{
  if(ridgeHandoff.coversWorld())return;
  const travel=openingSky.value.y;
  // The dense star arms can be sampled at two thirds until their grains
  // start to describe the land. Restore the complete surface field in time
  // for the bridge and waterfalls, and keep the initial metal chips intact.
  const starDensity=autoArrival()&&bloomOutput.enabled
   ? THREE.MathUtils.smoothstep(travel,.079,.116)*(1-THREE.MathUtils.smoothstep(travel,.43,.535)) : 0;
  // At the canopy approach, the drawn landscape already covers most of
  // the settling field. Thin only this residual layer as the camera lands.
  const canopy=reconstructArrival()?THREE.MathUtils.smoothstep(travel,.82,.91):0;
  ridgeHandoff.renderWorld(()=>{
   if(world&&desktopAuto()&&mode==='explore'){
    world.drawVisibleTerrain(scenePass.camera,()=>drawWorld(...args),'explore');
   }else if(world&&reconstructArrival()&&worldReveal>0){
    const earlyTiles=useArrivalTerrainTiles&&travel>=.709&&travel<.825;
    world.drawVisibleTerrain(scenePass.camera,()=>drawUnderSky(()=>drawWorld(...args)),earlyTiles?'tiled-arrival':'arrival');
   }else drawWorld(...args);
  },1-starDensity/3-.50*canopy,travel<.20&&autoArrival()&&bloomOutput.enabled);
 };
 // The ridge is the first full perspective view after the sky. Submit small
 // color batches during the covered flight, touching the same HDR attachments
 // and texture mips before the first visible valley frame.
 const approachView=camera.clone();
 approachView.position.set(3,20,50);approachView.lookAt(-1,16,-35);
 approachView.layers.set(29);approachView.updateMatrixWorld(true);
 const approachGroups:THREE.Object3D[][]=[];
 const approachLights:THREE.Light[]=[];
 let approachIndex=0;
 function prepareApproachBatches(){
  const root=scene.getObjectByName('AdventureEnvironment');if(!root)return;
  let group:THREE.Object3D[]=[];
  root.traverse(o=>{
   if(o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)){
    group.push(o);if(group.length===12){approachGroups.push(group);group=[];}
   }
  });
  if(group.length)approachGroups.push(group);
  scene.traverse(o=>{if(o instanceof THREE.Light)approachLights.push(o);});
 }
 function warmApproach(){
  if(!ready||!autoArrival()||transitionProgress<.20||transitionProgress>.64||approachIndex>=approachGroups.length)return;
  const root=scene.getObjectByName('AdventureEnvironment');if(!root)return;
  const range=approachGroups[approachIndex++];
  const lights=[...range,...approachLights];
  const masks=lights.map(o=>o.layers.mask);
  const prior=renderer.getRenderTarget(),shadow=renderer.shadowMap,auto=shadow.autoUpdate,pending=shadow.needsUpdate;
  const target=composer.writeBuffer, scissor=target.scissor.clone(),scissorTest=target.scissorTest,visible=root.visible;
  approachView.aspect=camera.aspect;approachView.updateProjectionMatrix();
  try{
   for(const o of lights)o.layers.enable(29);
   root.visible=true;shadow.autoUpdate=false;shadow.needsUpdate=false;
   target.scissor.set(Math.floor(target.width*.42),Math.floor(target.height*.42),64,64);
   target.scissorTest=true;renderer.setRenderTarget(target);
   renderer.render(scene,approachView);
  }finally{
   root.visible=visible;lights.forEach((o,i)=>{o.layers.mask=masks[i];});
   target.scissor.copy(scissor);target.scissorTest=scissorTest;
   shadow.autoUpdate=auto;shadow.needsUpdate=pending;renderer.setRenderTarget(prior);
  }
 }
 const bloom=new AdventureBloomPass(new THREE.Vector2(host.clientWidth,host.clientHeight),.22,.5,1.14,{ridgeLayer:ridgeHandoff.layer}),outputPass=new OutputPass(),bloomOutput=new AdventureBloomOutputPass(ridgeHandoff.layer);composer.addPass(bloom);composer.addPass(outputPass);composer.addPass(bloomOutput);
 const fxaa=new ShaderPass(FXAAShader);composer.addPass(fxaa);
 const grade=installDisplayGrade(fxaa,outputPass,bloomOutput);
 const impactPass=createIntroImpactPass();composer.addPass(impactPass);
 const linkInRenderTarget=(object:THREE.Object3D,view:THREE.Camera,target:THREE.WebGLRenderTarget|null,
  timeoutMs:number,targetScene?:THREE.Scene)=>{
  const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
  try{
   renderer.setRenderTarget(target);
   return compileScene({renderer,scene:object,targetScene,camera:view,signal:preparationAbort.signal,timeoutMs});
  }finally{renderer.setRenderTarget(previous,face,level);}
 };
 const linkFullscreenMaterials=(materials:THREE.Material[],view:THREE.Camera,timeoutMs:number)=>{
  const geometry=new THREE.BufferGeometry();
  const group=new THREE.Group();
  for(const material of materials)group.add(new THREE.Mesh(geometry,material));
  return linkInRenderTarget(group,view,null,timeoutMs).finally(()=>geometry.dispose());
 };
 const warmEntryProgram=(linked:Promise<void>,material:THREE.Material)=>{
  // Three r184 leaves uniform and attribute discovery until the first draw.
  const program=(renderer.properties.get(material) as {currentProgram?:PreparedWebGLProgram}).currentProgram;
  void linked.then(()=>{
   if(mode==='title'&&!preparationAbort.signal.aborted)program?.getUniforms?.();
  }).catch(()=>loadDiagnostics?.mark('prepare-entry-program-using-draw'));
 };
 const reuseCoveredTitle=options.coveredTitle&&!mobile&&
  !(debug&&new URLSearchParams(location.search).get('covered-title')==='reference');
 const drawComposer=()=>{
  if(reuseCoveredTitle&&mode==='title'&&!previewRequested&&!previewing){
   // The opaque entry screen covers this output. Warm the normal passes
   // once without submitting the same hidden picture every frame.
   if(drewCoveredTitle)return;
   drewCoveredTitle=true;
  }else drewCoveredTitle=false;
  if(mode==='prologue'&&prologue?.renderOpening())return;
  const impactAge=mode==='prologue' ? prologue?.impactAge() : undefined;
  impactPass.enabled=impactAge!==undefined;
  if(impactAge!==undefined){
   const {uAge,uViewport}=impactPass.uniforms;
   uAge.value=impactAge;
   uViewport.value.copy(visibleSize);
   const output=bloomOutput.enabled ? bloomOutput : outputPass;
   const swap=output.needsSwap, antialias=fxaa.enabled;
   // This lens pass needs the tone-mapped image in the read buffer.
   // Its samples preserve the analytic point edges during the impact.
   output.needsSwap=true;
   fxaa.enabled=false;
   try{composer.render();}
   finally{output.needsSwap=swap;fxaa.enabled=antialias;}
   return;
  }
  const landInView=mode==='explore'||mode==='finale'||(mode==='prologue'&&worldReveal>0);
  if(!landInView){
   // The sky and the title field are unlit. Keep the shadow programs
   // configured for landing without clearing their large map on title frames.
   const shadow=renderer.shadowMap, auto=shadow.autoUpdate, pending=shadow.needsUpdate;
   shadow.autoUpdate=shadow.needsUpdate=false;
   try{composer.render();}
   finally{shadow.autoUpdate=auto;shadow.needsUpdate=pending;}
   return;
  }
  const depthFirst=usesHighQuality(qualityMode)||autoArrival()||(desktopAuto()&&mode==='explore');
  if(!depthFirst){
   composer.render();
   return;
  }
  // Near opaque surfaces fill depth first. Render the distant mountain
  // behind the main world, ahead of the separately layered grass and sky.
  renderer.setOpaqueSort(compareOpaqueDepth);
  try { composer.render(); }
  finally { renderer.setOpaqueSort(null); }
 };

 // Query exactly one stage in diagnostic runs. A nested TIME_ELAPSED query
 // is invalid, so these wrappers replace the whole-frame query below.
 if(frameProfiler&&profileStage){
  const passes:Pass[]=profileStage==='scene'?[scenePass]:profileStage==='bloom'?[bloom]:[outputPass,bloomOutput];
  for(const pass of passes){const render=pass.render.bind(pass);pass.render=(renderer,write,read,delta,mask)=>{frameProfiler.beforeRender();try{render(renderer,write,read,delta,mask);}finally{frameProfiler.afterRender();}};}
 }
 function updateFXAA(){
  fxaa.enabled=wantsFXAA();
  const width=Math.floor(visibleSize.x*scenePixelRatio),height=Math.floor(visibleSize.y*scenePixelRatio);
  fxaa.material.uniforms.resolution.value.set(1/Math.max(1,width),1/Math.max(1,height));
  updateCoverageLabel();
 }
 function updateCoverageLabel(){
  renderer.domElement.dataset.antiAliasing=historyActive?'temporal':reconstructArrival()||reconstructWalk()?'cubic-reconstruction':fxaa.enabled?'fxaa':
   singleSampleSky||analyticStarFlow()?'point-falloff':diagnosticNoMsaa?'off-diagnostic':'msaa';
 }
 const logicalSize=new THREE.Vector2();
 const visibleSize=new THREE.Vector2(host.clientWidth,host.clientHeight);
 const dustViewportScale={value:1};
 const reuseViewport=!mobile&&!(debug&&new URLSearchParams(location.search).get('viewportResize')==='immediate');
 function visiblePixels(){
  const scale=renderer.getPixelRatio();
  return {width:Math.floor(visibleSize.x*scale),height:Math.floor(visibleSize.y*scale)};
 }
 function resizeBuffers(width:number,height:number,ratio:number){
  ratio=presentationRatio(ratio);
  renderer.getSize(logicalSize);
  const dimensionsChanged=visibleSize.x!==width||visibleSize.y!==height;
  const ratioChanged=renderer.getPixelRatio()!==ratio;
  const needsFinaleFit=mode==='finale'&&(logicalSize.x!==width||logicalSize.y!==height);
  if(!dimensionsChanged&&!ratioChanged&&!needsFinaleFit)return;
  drewCoveredTitle=false;
  skyHandoffTarget=undefined;
  visibleSize.set(width,height);
  const fitsBacking=width<=logicalSize.x&&height<=logicalSize.y;
  const sameBacking=!ratioChanged&&width===logicalSize.x&&height===logicalSize.y;
  // The ending and its DOM journal are aligned to the visible viewport.
  // A cropped backing buffer shifts the composite when the window narrows.
  const keepBacking=reuseViewport&&mode!=='finale'&&ready&&!ratioChanged&&fitsBacking&&
   logicalSize.x*logicalSize.y<=width*height*1.5;
  dustViewportScale.value=keepBacking?height/logicalSize.y:1;
  const canvas=renderer.domElement;
  if(keepBacking&&!sameBacking){
   // Keep the browser's presentation surface alive and crop it at the
   // container. Rendering into its upper-left corner preserves pixel scale.
   const pixels=visiblePixels();
   canvas.style.width=`${canvas.width/ratio}px`;
   canvas.style.height=`${canvas.height/ratio}px`;
   renderer.setViewport(0,(canvas.height-pixels.height)/ratio,pixels.width/ratio,pixels.height/ratio);
  }else{
   canvas.style.removeProperty('width');canvas.style.removeProperty('height');
   if(sameBacking)renderer.setViewport(0,0,width,height);
   else renderer.setDrawingBufferSize(width,height,ratio);
  }
  updateScenePixelRatio();
  if(dimensionsChanged)composer.setSize(width,height);
 }
 // Smooth High reconstructs the rainforest approach and the live walk at
 // the same resolution so the playable handoff keeps its temporal history.
 function sceneRatio(displayRatio:number){
  if(reconstructArrival()){
   // Start before the first terrain draw and recover finer detail as the
   // full-frame ridge layer fades away. Output reconstructs directly to screen.
   const scale=fixedForestRaster||worldReveal<RIDGE_HANDOFF_REVEAL_END
    ? AUTO_RIDGE_SCENE_SCALE : AUTO_CANOPY_SCENE_SCALE;
   return Math.min(displayRatio,scale);
  }
  if(autoArrival()&&transitionProgress>.39)return Math.min(displayRatio,Math.max(1,displayRatio*(2/3)));
  if(autoArrival()&&openingSky.value.y>=INTRO_TRANSIT.ribbons){
   return Math.min(displayRatio,Math.max(1,displayRatio*AUTO_STARFLOW_SCENE_SCALE));
  }
  if(reconstructWalk(displayRatio))return AUTO_WALK_SCENE_SCALE;
  return historyActive&&qualityMode==='smooth'
   ?Math.min(displayRatio,Math.max(1,displayRatio*SMOOTH_SCENE_SCALE)):displayRatio;
 }
 function resetHistory(){
  temporal.reset();
  bloomOutput.setTemporalFrame(null,null,null,null);
 }
 function updateScenePixelRatio(){
  const displayRatio=renderer.getPixelRatio();
  const effectsRatio=effectPixelRatio();
  const ratio=sceneRatio(effectsRatio);
  const reconstruct=reconstructArrival()||reconstructWalk();
  prologue?.setArrivalRaster(autoArrival()?ratio/effectsRatio:1);
  const reconstructScene=ratio<displayRatio&&(usesHighQuality(qualityMode)||reconstruct);
  const reconstructionChanged=bloomOutput.material.uniforms.reconstructScene.value!==reconstructScene;
  bloomOutput.setReconstruction(reconstructScene,
   fixedForestRaster&&edgeAwareForest&&reconstructArrival()&&worldReveal>0);
  if(scenePixelRatio===ratio){
   if(fxaa.enabled!==wantsFXAA())updateFXAA();
   else if(reconstructionChanged)updateCoverageLabel();
   return;
  }
  scenePixelRatio=ratio;
  composer.setPixelRatio(ratio);
  updateFXAA();
  resetHistory();
 }
 function updateOpeningCoverage(){
  // The name and flying stars use analytic point falloff. Maintain sampled
  // opaque edges once terrain is first visible, using the other buffer.
  const needsMsaa=!legacyMsaa&&!diagnosticNoMsaa&&!historyActive&&usesHighQuality(qualityMode);
  const analyticSky=needsMsaa&&useSingleSampleSky&&
   (mode==='title'||(mode==='prologue'&&worldReveal===0));
  if(singleSampleSky!==analyticSky){
   singleSampleSky=analyticSky;
   updateCoverageLabel();
  }
  scenePass.setSamples(needsMsaa&&!singleSampleSky?4:0);
  bloomOutput.needsSwap=!singleSampleSky;
 }
 function applyResolution(ratio:number){
  // Preserve readable native-resolution detail before spending GPU time on MSAA
  // and bloom; the high preset keeps every cinematic effect enabled.
  // Auto spends its budget on native/supersampled detail, without switching
  // the expensive HDR MSAA target on again each time resolution recovers.
  const directHigh=useDirectComposite&&usesHighQuality(qualityMode);
  const combinedOutput=(directHigh||desktopAuto())&&useCombinedOutput;
  if (combinedOutput && packedSceneSupported === undefined) {
    packedSceneSupported = supportsPackedSceneColor(renderer.getContext(), 4);
  }
  temporalAvailable=directHigh&&combinedOutput&&!mobile&&packedSceneSupported===true;
  historyActive=temporalAvailable&&wantsTemporal();
  resetHistory();
  ridgeHandoff.setDeferredComposite(combinedOutput&&useDeferredRidge);
  ridgeHandoff.setParticleScale(desktopAuto() ? .50 : 1);
  ridgeHandoff.setOverlapBudget(desktopAuto()&&useOverlapBudget);
  scenePass.setDirectMsaa(directHigh);
  updateOpeningCoverage();
  skyHandoffTarget=undefined;
  bloom.setDirectComposite(directHigh);
  bloom.setOutputComposite(combinedOutput);
  bloom.setPackedHDR(combinedOutput && packedSceneSupported === true && usePackedBloom);
  bloom.setPairedBlur((directHigh||combinedOutput)&&usePairedBlur);
  bloomOutput.enabled=combinedOutput;
  bloomOutput.setBloomTexture(combinedOutput?bloom.getBloomTexture():null);
  outputPass.enabled=!combinedOutput;
  // Fused High swaps after the scene and output; separate High swaps
  // after the scene and bloom. Auto runs FXAA after the combined output.
  outputPass.needsSwap=!directHigh;
  for(const target of [composer.renderTarget1,composer.renderTarget2]){
   const samples=directHigh?(!historyActive&&target===composer.writeBuffer?4:0):legacyMsaa&&usesHighQuality(qualityMode)?4:0;
   const compact=combinedOutput&&(desktopAuto()||historyActive||samples===4)&&packedSceneSupported;
   const type=compact?THREE.UnsignedInt101111Type:THREE.HalfFloatType;
   if(target.samples!==samples||target.resolveDepthBuffer||target.texture.type!==type||Boolean(target.depthTexture)!==historyActive){
     target.dispose();
     target.depthTexture=null;
     if(historyActive)target.depthTexture=new THREE.DepthTexture(target.width,target.height,THREE.UnsignedIntType);
     target.samples=samples;
     target.resolveDepthBuffer = false;
     target.resolveStencilBuffer = false;
     target.texture.format = compact ? THREE.RGBFormat : THREE.RGBAFormat;
     target.texture.type = type;
   }
  }
  const shadowSize=usesHighQuality(qualityMode)?(mobile?2048:4096):qualityMode==='low'||mobile?1024:2048;
  if(sun.shadow.mapSize.x!==shadowSize){sun.shadow.mapSize.set(shadowSize,shadowSize);sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.needsUpdate=true;}
  bloom.enabled=usesHighQuality(qualityMode)||((mode==='title'||mode==='finale'||mode==='prologue')&&qualityMode!=='low');
  resizeBuffers(host.clientWidth,host.clientHeight,ratio);updateFXAA();
  if(historyActive&&preparingArrivalHistory()){
   const target=composer.readBuffer;
   // Bring the native color/depth pair and the separate sky overlay online
   // while the title still covers the transition.
   renderer.initRenderTarget(target);renderer.initRenderTarget(composer.writeBuffer);
   ridgeHandoff.prepareHistoryOverlay(renderer,target.width,target.height);
  }else ridgeHandoff.releaseHistoryOverlay();
  prologue?.setParticleBudget(qualityState.particleScale,qualityMode);
 }
 function setQuality(value:QualityMode){
  if(qualityMode===value)return;
  qualityMode=value;
  if(compressedTextures&&!mobile){
   if(!fullQualityStarted)compressedTextures.compact=!usesHighQuality(value);
   else if(compressedTextures.compact&&usesHighQuality(value)){
    compressedTextures.compact=false;
    void world?.startFullQuality();
   }
  }
  if(fullQualityRequested&&!fullQualityStarted)requestFullQuality();
  qualityState=startingQuality(value);
  qualityElapsed=0;
  applyResolution(qualityState.ratio);
  redrawPausedScene();
  try{localStorage.setItem('zackshi.quality',value);}catch{}
 }
 applyResolution(qualityState.ratio);
 const prepareDeparturePrograms=options.coveredTitle&&!mobile&&renderer.extensions.has('KHR_parallel_shader_compile')&&
  !(debug&&new URLSearchParams(location.search).get('release-residency')==='reference');
 if(prepareDeparturePrograms){
  warmEntryProgram(linkFullscreenMaterials([impactPass.material],camera,1_800),impactPass.material);
  // The sky first takes over from the metal scene in the compositor's HDR buffer.
  warmEntryProgram(linkInRenderTarget(sky,camera,composer.readBuffer,1_800,scene),skyMat);
 }
 const player=new THREE.Group();player.userData.dynamicShadow=true;
 // Local metres around the 1.87m explorer, including animated limbs and pack.
 // Player translation carries this volume through jumps and atlas travel.
 player.userData.shadowEnvelope={min:[-3,-1.5,-3],max:[3,4.5,3]};
 player.position.set(SPAWN.x,terrainHeight(SPAWN.x,SPAWN.z),SPAWN.z);scene.add(player);
 let model:THREE.Group|undefined,mixer:THREE.AnimationMixer|undefined,footing:ReturnType<typeof createExplorerFooting>|undefined;
 let flight:ValleyFlight|undefined, mount:ReturnType<typeof rigStarwing>|undefined;
 let updateGear:ReturnType<typeof attachExpeditionGear>;
 let ridingPose:ReturnType<typeof createRidingPose>|undefined;
 let summoning=false, summonId=0;
 let overlook:ReturnType<typeof import('./sky-lookout').createSkyLookout>|undefined;
 const reducedFlight=matchMedia('(prefers-reduced-motion: reduce)');
 let lookoutPan=0,perchPan=0;
 let valley:{point:THREE.Vector3;eye:THREE.Vector3;aim:THREE.Vector3;yaw:number;pitch:number}|undefined;
 const stationPitch=-.16,overlookPitch=-.105;
 const landingEye=new THREE.Vector3(),landingAim=new THREE.Vector3();
 const avatarMaterials=new Map<THREE.Material,{opacity:number;depthWrite:boolean}>();let avatarVisibility=1;
 const previousCameraEye = new THREE.Vector3();
 let cameraReturn = 0;
 const airborneBones:Array<{bone:THREE.Object3D;base:THREE.Quaternion;angle:number;arm:boolean}>=[];
 let airbornePose=0,impact=0,landingAge=0;
 const actions:Record<string,THREE.AnimationAction>={};let currentAction='';
 const characterBlend=createExplorerAnimationBlend();
 let spine:THREE.Object3D|undefined, gaze:THREE.Object3D|undefined, lean=0,turnLead=0;
 const torsoBase=new THREE.Quaternion(),headBase=new THREE.Quaternion();
 let firstArrivalStrideUntil=0;
 let firstArrivalContact=false;
 let yaw=0,pitch:number=WALK_CAMERA.pitch,zoom:number=WALK_CAMERA.distance,avatarYaw=0,velocityY=0,jumpHeight=0;
 let grounded=true,jumpRequested=false;
 let lastGround:GroundView|undefined;
 // Keep the last stable footfall in memory during jumps, travel and flight.
 // Only a page lifecycle event needs to write it to storage.
 function rememberGround(){
  if(mobile||!grounded)return;
  const {x,z}=player.position;
  if(valley){
   // Keep the valley launch point even if the first flight began at spawn.
   lastGround??={x:valley.point.x,z:valley.point.z,yaw:valley.yaw,facing:valley.yaw,pitch:valley.pitch,zoom};
   lastGround.lookout??={x,z,yaw,facing:avatarYaw,pitch,zoom};
  }else if(!lastGround){
   // Merely watching the prologue again must not replace a saved walk.
   if(x===SPAWN.x&&z===SPAWN.z&&yaw===0&&pitch===WALK_CAMERA.pitch&&zoom===WALK_CAMERA.distance)return;
   lastGround={x,z,yaw,facing:avatarYaw,pitch,zoom};
   return;
  }
  if(!valley&&lastGround.lookout)delete lastGround.lookout;
  const view=lastGround.lookout??lastGround;
  view.x=x;view.z=z;view.yaw=yaw;view.facing=avatarYaw;
  view.pitch=pitch;view.zoom=zoom;
 }
 function saveGround(){
  if(lastGround)options.onGroundView?.(lastGround);
 }
 let camBlend=0,finaleTime=0,lastInteract=0,lastScan=-5,driveSpeed=0,footsteps=0;
 const footstepPoint=new THREE.Vector3();
 // Sample the same triangles as the feet and camera, including along the
 // folded rim. Restore the small clearance authored for the paving.
 const footSurface=(x:number,z:number)=>z<-WORLD_RADIUS?LOOKOUT.y-BASIN_INSET:world?.surfaceHeight(x,z)??(terrainHeight(x,z)-BASIN_INSET);
 const playerGround=createWalkingHeight(footSurface);
 let nearest:PlaceId|null=null,nearestDistance=Infinity;
 const keys=new Set<string>();const stick={x:0,y:0};let sprint=false;
 const movementCodes=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight']);
 const inputEvents:Array<{at:number;type:string;code?:string}>=[];
 function recordInput(type:string,code?:string){if(!debug)return;inputEvents.push({at:Math.round(performance.now()),type,code});if(inputEvents.length>32)inputEvents.shift();}
 const found=new Set(options.found.filter(id=>PLACES.some(p=>p.id===id&&id!=='beacon')));
 let returnLit=options.finaleSeen===true&&found.size===3;
 let lastTick=performance.now();const clock={getDelta(){const now=performance.now(),dt=(now-lastTick)/1000;lastTick=now;return dt;}};let raf=0,elapsed=0,frameTick=0,fpsFrames=0,fpsTime=0,fps=60,debugElapsed=.1;
 const shoulder=mobile?0:WALK_CAMERA.shoulder;
 const desiredCamera=new THREE.Vector3(),walkAim=new THREE.Vector3(),lookTarget=new THREE.Vector3(),smoothLook=new THREE.Vector3(0,2,-6),direction=new THREE.Vector3();
 let journey:JourneyState|undefined;
 let journeyDestination:PlaceId|null=null;
 const frameNotifier=createAdventureFrameNotifier(options.onFrame);let uiUpdates=0;
 const audio=createAdventureAudio(renderer.domElement,options.takeEntryAudio,visiblePixels);
 const sonarEcho=createSonarEcho();
 const sonarPulses=createSonarPulses();
 const sonarDiscoveries=new Map<PlaceId,number>();
 const scanMaterial=new THREE.ShaderMaterial({
  transparent:true,depthWrite:false,side:THREE.FrontSide,
  uniforms:{pulseData:{value:pulseData},echoRadius:{value:0},echoOpacity:{value:0},echoOffset:{value:new THREE.Vector2()}},
  vertexShader:`varying vec2 localXZ; varying float terrainHeight;
   void main(){localXZ=position.xz;terrainHeight=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 localXZ; varying float terrainHeight;
   ${SONAR_SURFACE_FRAGMENT}
   uniform vec4 pulseData[${SONAR_MAX_PULSES}];
   uniform float echoRadius,echoOpacity;
   uniform vec2 echoOffset;
   float crest(float distanceToRing){
    float width=distanceToRing*1.5;
    return exp(-width*width)+.18*exp(-abs(distanceToRing)*.7);
   }
   void main(){
    float outgoing=0., memory=0.;
    float ink=sonarContourInk(terrainHeight);
    for(int i=0;i<${SONAR_MAX_PULSES};i++){
     vec4 pulse=pulseData[i];
     if(pulse.z<0.) continue;
     float d=length(localXZ-pulse.xy);
     if(pulse.w>0.) outgoing+=crest(d-pulse.z*${SONAR_SPEED.toFixed(1)})*pulse.w;
     memory=max(memory,sonarMemoryAt(pulse.z,d)*ink);
    }
    float answer=0.;
    if(echoOpacity>0.) answer=crest(length(localXZ-echoOffset)-echoRadius)*echoOpacity;
    float alpha=min(1.,outgoing+memory+answer);
    vec3 color=mix(vec3(.92,.72,.39),vec3(.47,.69,.94),answer/max(.0001,alpha));
    gl_FragColor=vec4(color,alpha);
   }`
 });
 // The wave renders the same terrain triangles. Separate attribute wrappers
 // share their immutable CPU bytes but own their WebGL upload and disposal.
 const scanGeo=new THREE.BufferGeometry();
 const scan=new THREE.Mesh(scanGeo,scanMaterial);scan.position.y=.095;scan.visible=false;scene.add(scan);
 let scanRows=0,indicesPerRow=0,metresPerRow=1;
 const scanTimes:number[]=[];
 let scanAge=Infinity;
 let firstSignalAt=Infinity, firstSignalHeard=options.firstReplyReceived===true;
 function clearSonar(){
  firstSignalAt=Infinity;
  world?.clearTrailReply();
  scanTimes.length=0;scanAge=Infinity;resetSonarEcho(sonarEcho);resetSonarPulses(sonarPulses);sonarDiscoveries.clear();for(const value of pulseData)value.set(0,0,-1,0);scan.visible=false;
 }
 // Mouse aiming is independent of drag-look and the player-centred Q pulse.
 const surveyEnabled=!mobile&&!(debug&&new URLSearchParams(location.search).get('survey')==='off');
 const surveyPointer=new THREE.Vector2(),surveyRay=new THREE.Raycaster();
 const surveyTarget=new THREE.Vector3(),surveyCamera=new THREE.Matrix4();
 let surveySeen=false,surveyDirty=false,surveyValid=false,surveyEnergy=0,surveyTick=1;
 let surveyPicks=0,surveyCost=0,surveyMaxCost=0;let surveyFocus:string|undefined;
 function surveyDebug(){if(debug)renderer.domElement.dataset.survey=JSON.stringify({enabled:surveyEnabled,active:surveySeen,hit:surveyValid,focus:surveyFocus??null,point:surveyValid?surveyTarget.toArray().map(n=>Number(n.toFixed(3))):null,strength:Number(surveyEnergy.toFixed(3)),picks:surveyPicks,meanPickMs:surveyPicks?surveyCost/surveyPicks:0,maxPickMs:surveyMaxCost});}
 function clearSurvey(){surveySeen=false;surveyValid=false;surveyEnergy=0;surveyDirty=false;surveyFocus=undefined;world?.setSurveyLight(undefined,0);surveyDebug();}
 function setSurveyPointer(e:PointerEvent){
  const rect=host.getBoundingClientRect();
  if(!rect.width||!rect.height||e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)return false;
  surveyPointer.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
  return true;
 }
 function aimSurvey(e:PointerEvent){
  if(!surveyEnabled||paused||journey||flight||mode!=='explore'||e.pointerType==='touch')return;
  if(!setSurveyPointer(e)){clearSurvey();return;}
  surveySeen=true;surveyDirty=true;
 }
 function pickSurveySurface(){
   const began=performance.now();surveyTick=0;surveyDirty=false;surveyCamera.copy(camera.matrixWorld);surveyPicks++;
   surveyRay.setFromCamera(surveyPointer,camera);surveyRay.near=.12;surveyRay.far=80;
   if(!world)return;
   const terrain=intersectSurveyTerrain(surveyRay.ray.origin,surveyRay.ray.direction,world.surfaceHeight);
   if(terrain)surveyRay.far=terrain.distance+.03;
   // Real nearby stone/architecture can intercept the ray before the ground.
   // The environment omits distant mountains and dense foliage from picking.
   const surface=surveyRay.intersectObjects(world.surveySurfaces(),false)[0];
   const point=surface?.point??terrain;
   surveyValid=!!point&&Math.hypot(point.x-player.position.x,point.z-player.position.z)<=32;
   if(surveyValid&&point)surveyTarget.set(point.x,point.y,point.z);
   surveyFocus=undefined;
   if(surveyValid&&surface)for(let object:THREE.Object3D|null=surface.object;object;object=object.parent){if(object.name.startsWith('Landmark_')){surveyFocus=object.name.slice(9);break;}}
   const cost=performance.now()-began;surveyCost+=cost;surveyMaxCost=Math.max(surveyMaxCost,cost);
 }
 function updateSurvey(dt:number){
  if(!surveyEnabled||!surveySeen||mode!=='explore'||journey){if(surveyEnergy)clearSurvey();return;}
  camera.updateMatrixWorld();surveyTick+=dt;
  if(surveyTick>=1/30&&(surveyDirty||!surveyCamera.equals(camera.matrixWorld)))pickSurveySurface();
  surveyEnergy=THREE.MathUtils.damp(surveyEnergy,surveyValid?1.8:0,14,dt);
  world?.setSurveyLight(surveyTarget,surveyEnergy,surveyFocus);
 }
 const dustCount=mobile?180:450;const dustGeo=new THREE.BufferGeometry();const dustPos=new Float32Array(dustCount*3);
 for(let i=0;i<dustCount;i++){dustPos[i*3]=(Math.random()-.5)*110;dustPos[i*3+1]=Math.random()*20;dustPos[i*3+2]=(Math.random()-.5)*110;}
 dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
 const moteSize=.055;
 const dustMaterial=new THREE.PointsMaterial({color:'#f5d99a',size:moteSize,transparent:true,opacity:.45,depthWrite:false});
 dustMaterial.onBeforeCompile=shader=>{
  // Three supplies point size in device pixels. Limit near-camera motes to
  // five CSS pixels, and feather their silhouette within the point sprite.
  shader.uniforms.uDustViewportScale=dustViewportScale;
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uDustViewportScale;')
   .replace('#include <logdepthbuf_vertex>',
   `gl_PointSize=min(gl_PointSize*uDustViewportScale,size*${(5/moteSize).toFixed(3)});
#include <logdepthbuf_vertex>`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
   vec2 mote=gl_PointCoord*2.-1.;
   float radial=dot(mote,mote);
   diffuseColor.a*=1.-smoothstep(.04,1.,radial);
   #include <alphatest_fragment>`);
 };
 const dust=new THREE.Points(dustGeo,dustMaterial);scene.add(dust);
 const shadowCanvas=document.createElement('canvas');shadowCanvas.width=64;shadowCanvas.height=64;const ctx=shadowCanvas.getContext('2d')!;
 const grad=ctx.createRadialGradient(32,32,2,32,32,30);grad.addColorStop(0,'rgba(0,0,0,.6)');grad.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=grad;ctx.fillRect(0,0,64,64);
 const contact=new THREE.Mesh(new THREE.PlaneGeometry(1.7,1.7),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false,opacity:.65}));contact.rotation.x=-Math.PI/2;scene.add(contact);
 function reportFatal(message:string){if(fatal||disposed)return;fatal=true;introPreview?.dispose();introPreview=undefined;previewing=false;preparationAbort.abort();loadWatchdog.close();loadDiagnostics?.mark('fatal');loadDiagnostics?.close();options.onFatal(message);}
 const loader=new GLTFLoader(loadingManager);reportLoad();
 loader.load('/models/adventure/explorer.glb',gltf=>{
  if(disposed||fatal){disposeObject(gltf.scene);return;}
  loadDiagnostics?.mark('hero-parsed');
  heroLoad=1;reportLoad();
  model=gltf.scene;
  model.traverse(object=>{
   if(!(object instanceof THREE.Mesh))return;
   object.castShadow=object.receiveShadow=true;
   const materials=Array.isArray(object.material)?object.material:[object.material];
   for(const material of materials){
    if(!(material instanceof THREE.MeshStandardMaterial))continue;
    const visor=material.name==='Vanguard_VisorMat';
    if(!visor)material.color.multiply(new THREE.Color('#ccdff7'));
    material.envMapIntensity=visor ? 1.08 : 1.04;material.roughness=visor ? .26 : .57;material.metalness=visor ? .38 : .14;
    for(const texture of [material.map,material.normalMap]){
     if(!texture)continue;
     // Three clamps this request to the cached hardware limit at upload.
     texture.anisotropy=16;
     texture.needsUpdate=true;
    }
   }
  });
  const box=new THREE.Box3().setFromObject(model);const h=box.max.y-box.min.y;model.scale.setScalar(1.87/h);model.position.y=-box.min.y*(1.87/h);
  player.add(model);updateGear=attachExpeditionGear(model);
  if(!mobile)ridingPose=createRidingPose(model);
  mixer=new THREE.AnimationMixer(model);footing=createExplorerFooting(model);
  // One blend-capable shader handles the close-camera fade. At normal
  // distances the authored opacity and depth state make each surface solid.
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (avatarMaterials.has(material)) continue;
      avatarMaterials.set(material, {opacity: material.opacity, depthWrite: material.depthWrite});
      material.transparent = true;
      world?.registerExplorerMaterial(material);
    }
  });
  for(const clip of gltf.animations){if(clip.name==='TPose')continue;actions[clip.name]=mixer.clipAction(clip);}
  animateCharacter('Idle');model.rotation.y=avatarYaw;
  spine=explorerBone(model,'Spine1');gaze=explorerBone(model,'Head');
  if(spine)torsoBase.copy(spine.quaternion);
  if(gaze)headBase.copy(gaze.quaternion);
  for(const [name,angle] of [['LeftUpLeg',-.38],['RightUpLeg',-.24],['LeftLeg',.68],['RightLeg',.46],['LeftArm',-.45],['RightArm',-.45]] as const){const bone=explorerBone(model,name);if(bone)airborneBones.push({bone,base:bone.quaternion.clone(),angle,arm:name.endsWith("Arm")});}
  loadDiagnostics?.mark('hero-configured');
  void Promise.all([worldReadyPromise,sharedAssetsReady]).then(async()=>{
    if(disposed||fatal)return;
    // The loading word uses its own shader. Wait for the HDR request before
    // spending a cube capture and convolution on the alternate studio light.
    if(!landscapeEnvironment){
     const pmrem=new THREE.PMREMGenerator(renderer),studio=new RoomEnvironment();
     try{
      studioEnvironment=pmrem.fromScene(studio,.04);
      scene.environment=studioEnvironment.texture;scene.environmentIntensity=.23;
      loadDiagnostics?.mark('studio-lighting-ready');
     }finally{studio.dispose();pmrem.dispose();}
    }
    // Finite point lights have zero contribution outside their range, so
    // fragments beyond that range can skip attenuation and the BRDF.
    const pointGuard=!(debug&&new URLSearchParams(location.search).get('pointguard')==='off');
    const pointGuardMaterials=pointGuard?installPointLightCulling(scene):0;
    if(debug)renderer.domElement.dataset.pointLightCulling=JSON.stringify({enabled:pointGuard,materials:pointGuardMaterials});
    if(!(debug&&new URLSearchParams(location.search).get('prepare')==='off')){
     if(desktopAuto())ridgeHandoff.preparePointVisibility();
     preparationPromise=prepareBeforeReady();
     await preparationPromise;
     if(!disposed&&!fatal){textureUploads=createTextureUploadQueue(renderer,collectStartupTextures(scene));textureUploads.markPrepared();}
    }
    if(disposed||fatal)return;
    if(desktopAuto()){ridgeHandoff.preparePointVisibility();prepareApproachBatches();}
    if(options.resumeLookout){
     // The upper shelf is optional. A failed chunk still leaves a valley save.
     const sky=await import('./sky-lookout').catch(()=>null);
     if(disposed||fatal)return;
     if(sky)installLookout(sky.createSkyLookout);
    }
    ready=true;loadWatchdog.close();loadDiagnostics?.mark('ready');loadDiagnostics?.close();prologue?.setLoading(1);options.onLoading(1);options.onReady();
    if(fullQualityRequested)requestFullQuality();
    if(world?.degraded())options.onSecret(options.locale==='zh'?'部分材质未载入，已使用轻量场景。':'Some textures are unavailable. Lightweight materials are active.');
   }).catch(error=>{
    if(disposed||preparationAbort.signal.aborted)return;
    if(debug)host.dataset.preparationError=error instanceof Error?error.message:String(error);
    reportFatal(options.locale==='zh'?'图形资源准备失败，可以阅读文字版或重试探索。':'Graphics preparation failed. Read the text edition or retry exploration.');
   });
 },progress=>{if(disposed||fatal)return;loadWatchdog.progress('hero-bytes',progress.loaded);if(progress.total){heroLoad=Math.min(1,progress.loaded/progress.total);reportLoad();}},()=>reportFatal(options.locale==='zh'?'人物资源未能加载':'The explorer could not be loaded'));
 function animateCharacter(name:string){
  if(name===currentAction||!actions[name])return;
  const previous=actions[currentAction],next=actions[name];
  const gait=isGait(name),previousGait=isGait(currentAction)?currentAction:undefined;
  const firstArrivalStride=gait&&!previousGait&&elapsed<firstArrivalStrideUntil;
  if(firstArrivalStride){
   firstArrivalStrideUntil=0;
   firstArrivalContact=true;
  }
  const blend=firstArrivalStride ? .065 : gait ? .15 : .29;
  if(!characterBlend.has(next)){
   next.reset().setEffectiveTimeScale(1);
   if(gait)next.time=transferGaitPhase(name,previousGait,previous?previous.time/previous.getClip().duration:0)*next.getClip().duration;
  }
  characterBlend.play(next,blend);currentAction=name;
 }
 let inspection:ReturnType<typeof createStationInspection>|undefined;
 let stationLabel:THREE.Sprite|undefined;
 function inspectStation(id:ArchiveStation|null,viewFraction=.62){
  if(id===null){
   if(inspection){inspection.restore();inspection=undefined;stationLabel=undefined;syncWorldAudio();}
   return;
  }
  if(disposed||fatal||!ready||mode!=='explore')return;
  if(inspection?.id===id){inspection.resize(viewFraction);return;}
  // Inspections draw a different camera directly into the same buffers.
  // Neither view can use the other camera's colour or depth as history.
  resetHistory();
  inspection?.restore();
  const model=scene.getObjectByName('Landmark_'+id);
  inspection=createStationInspection(id,camera,viewFraction,matchMedia('(prefers-reduced-motion: reduce)').matches,model);
  syncWorldAudio();
  stationLabel=model?.children.find((child):child is THREE.Sprite=>child instanceof THREE.Sprite);
 }
 function renderInspection(dt:number){
  if(!inspection?.update(dt,host.clientWidth,host.clientHeight))return;
  const previousCamera=scenePass.camera;
  const labelVisible=stationLabel?.visible;
  world?.setCameraSightline(inspection.foliageDepth,'inspect');
  scenePass.camera=inspection.camera;
  if(stationLabel)stationLabel.visible=false;
  try{
   shadowCache.prepare(inspection.camera,useShadowCache);
   if(bloomOutput.enabled)bloomOutput.setBloomTexture(bloom.enabled?bloom.getBloomTexture():null);
   composer.render();
  }finally{
   scenePass.camera=previousCamera;
   if(stationLabel)stationLabel.visible=labelVisible??true;
  }
 }
 function markFound(id:PlaceId){
  if(id==='beacon'||found.has(id))return;
  found.add(id);
  const station=PLACES.find(place=>place.id===id)!;
  // Pan in the same frame as the rendered view, including after atlas travel.
  camera.updateWorldMatrix(true,false);
  const matrix=camera.matrixWorld.elements;
  audio.playLandmark(landmarkEcho(id,player.position,station,{x:matrix[0],z:matrix[2]}));
  if(world&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   world.clearTrailReply();
   world.sendTrailReply(nextObjective(player.position,found),player.position);
  }
  options.onDiscover(id);
 }
 function updateNearest(){nearest=null;nearestDistance=Infinity;for(const p of PLACES){const d=Math.hypot(p.x-player.position.x,p.z-player.position.z);if(d<nearestDistance){nearest=p.id;nearestDistance=d;}}}
 function endFlight(reason:'clear'|'depart'|'land'='clear'){
  const landed=reason==='land';
  if(reason!=='depart')mount?.hide();
  if(!summoning&&!flight)return;
  const arrival=landed&&flight?.landingAt;
  ++summonId;summoning=false;
  if(flight){
   player.position.copy(landed?flight.touchdown:flight.origin);player.rotation.set(0,0,0);
   if(landed&&flight.landingOnBridge){
    overlook?.aim(nextObjective(LOOKOUT,found));
    yaw=avatarYaw=Math.PI;pitch=overlookPitch;
   }else if(landed&&valley){
    if(!arrival){yaw=avatarYaw=valley.yaw;pitch=valley.pitch;landingEye.copy(valley.eye);landingAim.copy(valley.aim);}
    valley=undefined;
   }
   if(arrival){yaw=avatarYaw=STATION_HEADING[arrival];pitch=stationPitch;}
   if(reason==='depart'){
    // Walk immediately along the inspected heading and ease out of the two-shot.
    yaw=flight.yaw+flight.orbit;
    avatarYaw=flight.yaw+(model?.rotation.y??0);
    cameraReturn=CAMERA_RETURN_SECONDS;
    mount?.depart(flight);
    if(flight.approach>.35)audio.play('wing');
   }else if(landed||!flight.landingAt){camera.position.copy(landingEye);smoothLook.copy(landingAim);}
   ridingPose?.restore();
   if(model)model.rotation.y=avatarYaw;
   flight=undefined;lookoutPan=0;contact.visible=true;clearInput();updateNearest();
  }
  options.onFlight?.(null);
  if(arrival)announceArrival(arrival);
 }
 function installLookout(create:typeof import('./sky-lookout').createSkyLookout){
  if(overlook)return overlook;
  overlook=create(scene.getObjectByName('AdventureEnvironment')?.userData.shrineRelief,world?.mountainHeight);
  scene.add(overlook.group);
  return overlook;
 }
 async function prepareFlight(dragon:THREE.Group,clouds:THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>){
  // Start the colour and shadow passes together. Three's shadow pass uses
  // the same lights and skin attributes, but renders without scene fog.
  // Warm the first high-altitude draw during the summon, before the climb.
  const links=[dragon,clouds].map(object=>linkInRenderTarget(object,camera,composer.readBuffer,350,scene));
  renderer.initTexture(clouds.material.uniforms.field.value);
  const body=dragon.getObjectByProperty('isSkinnedMesh',true);
  if(renderer.shadowMap.enabled&&body instanceof THREE.SkinnedMesh&&!Array.isArray(body.material)){
   const depth=new THREE.MeshDepthMaterial({side:THREE.DoubleSide});
   body.material.addEventListener('dispose',()=>depth.dispose());
   const caster=new THREE.SkinnedMesh(body.geometry,depth);
   const fog=scene.fog;
   scene.fog=null;
   try{links.push(linkInRenderTarget(caster,sun.shadow.camera,composer.readBuffer,350,scene));}
   finally{scene.fog=fog;}
  }
  dragon.traverse(node=>{
   if(node instanceof THREE.SkinnedMesh&&node.material.map)renderer.initTexture(node.material.map);
  });
  // A timeout can fall back to normal first-use compilation.
  await Promise.allSettled(links);
 }
 async function toggleFlight(guided=false){
  if(disposed||fatal||mode!=='explore'||paused||journey||mobile||!model)return;
  if(guided&&(!flight||flight.approach<1))return;
  if(flight){
   if(!flight.waiting){
    if(!guided)flight.returnHome();
    else if(flight.rejoinLookout())keys.clear();
   }else if(!flight.mount(guided)){endFlight('depart');return;}
   else{clearInput();contact.visible=false;audio.play('enter');}
   options.onFlight?.(flight.readout());
   return;
  }
  if(summoning){endFlight();return;}
  if(!matchMedia('(min-width: 801px) and (pointer: fine)').matches)return;
  const canLift=()=>grounded&&(!!valley||Math.hypot(player.position.x,player.position.z)<=42);
  if(!canLift()){
   options.onSecret(options.locale==='zh'?'在谷心平地上呼唤星翎。':'Call Starwing from the valley floor.');return;
  }
  // Keep the model out of entry and mobile downloads. Ignore a late result after a
  // map journey, replay, cancellation or renderer teardown.
  const request=++summonId;
  if(!mount){
   summoning=true;options.onFlight?.('loading');
   try{
    const [{scene:dragon},{createSkyLookout}]=await Promise.all([
     new GLTFLoader().loadAsync('/models/adventure/starwing.glb'),import('./sky-lookout')
    ]);
    if(disposed||request!==summonId){disposeObject(dragon);return;}
    const rig=rigStarwing(dragon,contact);
    await prepareFlight(dragon,installLookout(createSkyLookout).clouds);
    if(disposed||request!==summonId){disposeObject(dragon);return;}
    mount=rig;scene.add(rig.frame);shadowCache.registerDynamic(dragon);
   }catch{
    if(!disposed&&request===summonId){
     endFlight();options.onSecret(options.locale==='zh'?'星翎暂时没有回应，请再试一次。':'Starwing is out of reach. Try again.');
    }
    return;
   }
   if(paused||hidden||fatal||!canLift()){endFlight();return;}
   summoning=false;
  }
  clearSonar();clearInput();
  landingEye.copy(camera.position);landingAim.copy(smoothLook);
  flight=new ValleyFlight(player.position,valley?.yaw??yaw,found,valley?.point,playerGround);flight.summon(yaw);
  overlook?.aim(nextObjective(LOOKOUT,found));
  perchPan=perchAngle(flight.origin,flight.yaw,walls);
  mount.settle(flight,playerGround);
  options.onFlight?.(flight.readout());audio.play('scan');
 }
 function updateFlight(ride:ValleyFlight,dt:number){
  const {landingAt:landing,approach,time}=ride;
  if(ride.step(dt,keys,activePointer!==null)){endFlight('land');audio.play('alight');return;}
  if(approach<1&&ride.approach===1)audio.play('alight');
  if(time<TAKEOFF.seat&&ride.time>=TAKEOFF.seat)audio.play('wing');
  if(!landing&&ride.landingAt)stationView(ride.landingAt,ride.touchdown,landingEye,landingAim);
  const {position:p,height,orbit,tilt,bank}=ride;
  player.position.copy(p);player.rotation.set(ride.pitch,ride.yaw,bank,'YXZ');
  mount!.pose(ride,dt);
  ridingPose?.apply(ride,mount!.root.position);
  const face=THREE.MathUtils.smootherstep(ride.approach,0,.82);
  const greeting=face*(1-THREE.MathUtils.smootherstep(ride.time,.42,1.55));
  if(model){
   // Start at the last walking heading, even after looking back over a shoulder.
   const facing=mount!.greeting, turn=avatarYaw-ride.yaw-facing;
   model.rotation.y=ride.dismount?0:(Math.atan2(Math.sin(turn),Math.cos(turn))*(1-face)+facing)*(1-ride.seated);
  }
  ridingPose?.greet(ride,mount!.eyes);
  // Hold the chosen side until the rider clears the tallest station.
  const shelter=perchPan!==0 ? 1-THREE.MathUtils.smootherstep(ride.time,1.64,3.42) : 0;
  const boom=height+(1-height)*Math.max(greeting,shelter*face)*.68;
  const high=THREE.MathUtils.smootherstep(p.y,41,86);
  // The boom rises with the rider. Interpolate the offset, never the altitude twice.
  const reveal=THREE.MathUtils.smootherstep(ride.time,2.9,6.7);
  // First clear the trees in profile, then leave room for the tail in the chase view.
  // Ease over one shoulder so the rider and the landing terrace read separately.
  const pan=ride.guide==='lookout'&&!reducedFlight.matches?THREE.MathUtils.smootherstep(-p.z,32,94):0;
  if(activePointer===null)lookoutPan=THREE.MathUtils.damp(lookoutPan,pan,pan?3:1.18,dt);
  // Move past the rider's shoulder. Give the outer wing its full span
  // again as the player swings around the dragon or looks underneath it.
  const {smootherstep,lerp}=THREE.MathUtils;
  const offAxis=Math.max(Math.abs(Math.sin(orbit*.5))/.55,Math.abs(tilt)/6);
  const close=ride.chase*(1-smootherstep(offAxis,0,1));
  const profile=lerp((perchPan<0?-1.09:1.09)*(1-reveal)*(1-greeting)+lookoutPan*.78,perchPan,shelter);
  const azimuth=lerp(profile,.43,close);
  const rising=ride.time<FLIGHT.lift;
  const view=ride.viewYaw+azimuth+(rising?0:orbit);
  // Uncover the ringed planet past the dial. On the way back keep the terrace in sight.
  const north=THREE.MathUtils.smootherstep(LOOKOUT.z-p.z,-2,38);
  // On the northbound launch, raise the view with the first wingbeats
  // so the islands stay in frame as the camera swings behind the saddle.
  const opening=ride.fromLookout?height*smootherstep(Math.cos(view),0,.85)*smootherstep(LOOKOUT.z-p.z,-22,14):0;
  const horizon=Math.max(north,opening)*(.68+.32*Math.cos(view));
  const wide=Math.max(11.28,15.2/camera.aspect)-1.35*(1-reveal)+Math.max(0,ride.pitch)*3.2+1.6*(high+reveal);
  const back=lerp(wide,Math.max(3.35,4/camera.aspect),close);
  const shoulderLift=Math.sin(azimuth+orbit)**2*2.25+Math.sin(orbit)**2*5.8*greeting;
  const elevation=lerp(2.52+reveal*2.46+shoulderLift+high*6-horizon*8,2.68-.45*ride.pitch,close);
  desiredCamera.set(Math.sin(view)*back,elevation+tilt*(1-close*.68),Math.cos(view)*back);
  const base=rising?ride.origin:ride.touchdown;
  const home=!rising&&!ride.landingAt&&!ride.landingOnBridge?valley:undefined;
  walkAim.subVectors(home?.eye??landingEye,base);
  camera.position.lerpVectors(walkAim,desiredCamera,boom).add(p);
  lookTarget.copy(p);lookTarget.y+=1.23+.41*(1-reveal)+horizon*2.2;
  const offset=lerp(lookoutPan*3.2,.82,close);
  lookTarget.x+=offset*Math.cos(view);
  lookTarget.z-=offset*Math.sin(view);
  lookTarget.y=lerp(lookTarget.y+lookoutPan*1.4,p.y+2.08+ride.pitch*1.45,close);
  const lead=greeting*mount!.perch.x*.66;
  lookTarget.x+=lead*Math.cos(ride.yaw);lookTarget.z-=lead*Math.sin(ride.yaw);
  walkAim.subVectors(home?.aim??landingAim,base).add(p);
  smoothLook.lerpVectors(walkAim,lookTarget,boom);
  // Frame the space between the visor and the lowered snout. Keep the camera
  // outside the folded wing, even when orbiting a perch on the far side.
  const lens=clamp(20/camera.aspect,13,40);
  const fov=60+ride.speed*.48-(ride.waiting?ride.zoom*(60-lens):0);
  camera.fov=THREE.MathUtils.damp(camera.fov,fov,ride.waiting?7:4,dt);
  camera.updateProjectionMatrix();
  if(camera.fov<59.99){
   walkAim.copy(mount!.perch).multiplyScalar(.2).applyAxisAngle(camera.up,ride.yaw).add(p);
   walkAim.y+=WALK_CAMERA.aimHeight;
   smoothLook.lerp(walkAim,clamp((60-camera.fov)/(60-lens),0,1));
  }
  // Orbit the pair together. Rotating just one end of the boom cuts through the wing.
  if(rising){
   if(orbit)camera.position.sub(smoothLook).applyAxisAngle(camera.up,orbit).add(smoothLook);
   camera.position.y=Math.max(camera.position.y,ride.origin.y+.74);
  }
  if(frameTick+dt>.1)options.onFlight?.(ride.readout());
 }
 function cancelJourney(){endFlight();valley=undefined;clearSonar();journey=undefined;journeyDestination=null;player.visible=true;contact.visible=true;}
 function resolveWalkEye(out:THREE.Vector3,pivot:THREE.Vector3,distance:number,heading=yaw,tilt=pitch,offset:number=shoulder){
  setWalkEye(out,pivot,heading,tilt,distance,offset);
  const surfaceHeight=world?.surfaceHeight??terrainHeight;
  out.y=Math.max(out.y,(pivot.z<-WORLD_RADIUS?LOOKOUT.y:surfaceHeight(out.x,out.z))+1.1);
  const baseFraction=cameraClearanceFraction(pivot,out,allSolids,surfaceHeight);
  const recovered=recoverCameraBoom(pivot,out,allSolids,surfaceHeight,.24,{baseFraction});
  const fraction=recovered===out?baseFraction:cameraClearanceFraction(pivot,recovered,allSolids,surfaceHeight);
  out.copy(recovered).lerpVectors(pivot,out,fraction);
 }
 function finishJourney(){
  const active=journey;if(!active||!journeyDestination)return;
  const end=sampleJourney(active,active.duration);
  player.position.set(active.endPlayer.x,active.endPlayer.y,active.endPlayer.z);
  camera.position.set(end.camera.x,end.camera.y,end.camera.z);smoothLook.set(end.target.x,end.target.y,end.target.z);
  jumpHeight=0;velocityY=0;grounded=true;jumpRequested=false;camBlend=1;
  yaw=avatarYaw=STATION_HEADING[journeyDestination];pitch=stationPitch;
  journey=undefined;const id=journeyDestination;journeyDestination=null;player.visible=true;contact.visible=true;
  announceArrival(id);
 }
 function notifyFrame(moving=false){
  if(frameNotifier.notify({x:player.position.x,z:player.position.z,heading:flight?.yaw??yaw,
   nearest:flight?null:nearest,distance:nearestDistance,journey:journeyDestination,moving,mode,fps}))uiUpdates++;
 }
 function announceArrival(id:PlaceId){
  rememberGround();
  markFound(id);
  audio.play('scan');
  updateNearest();
  notifyFrame();
  options.onSecret('');
 }
 function stationView(id:PlaceId,point:THREE.Vector3,eye:THREE.Vector3,aim:THREE.Vector3){
  const heading=STATION_HEADING[id];
  const pivot=point.clone();pivot.y+=WALK_CAMERA.aimHeight;
  resolveWalkEye(eye,pivot,zoom,heading,stationPitch);
  setWalkAim(aim,pivot,heading,eye,shoulder,stationPitch);
 }
 function beginJourney(id:PlaceId){
  endFlight();valley=undefined;
  const place=PLACES.find(item=>item.id===id);if(!place||!ready)return;
  if(journey&&journeyDestination===id){journey.elapsed=journey.duration;return;}
  clearSonar();
  if(journey)cancelJourney();
  const startPlayer={x:player.position.x,y:player.position.y,z:player.position.z};
  const endPlayer=stationApproach(place,playerGround);
  const startCamera={x:camera.position.x,y:camera.position.y,z:camera.position.z};
  const startTarget={x:smoothLook.x,y:smoothLook.y,z:smoothLook.z};
  const distance=Math.hypot(endPlayer.x-startPlayer.x,endPlayer.z-startPlayer.z);
  if(distance<1.2){
   player.position.set(endPlayer.x,endPlayer.y,endPlayer.z);jumpHeight=0;velocityY=0;grounded=true;
   announceArrival(id);return;
  }
  const duration=clamp(1.8+distance/35,1.8,2.6);
  const safeEnd=new THREE.Vector3(),endTarget=new THREE.Vector3();
  stationView(id,endPlayer,safeEnd,endTarget);
  if(!world)return;
  const terrain=world.surfaceHeight;
  const clearancePlan=planJourneyClearance(startCamera,safeEnd,
   startPlayer.z<-WORLD_RADIUS?(x,z)=>z<-WORLD_RADIUS?LOOKOUT.y:terrain(x,z):terrain,allSolids);
  journey=createJourney({duration,startCamera,endCamera:safeEnd,startTarget,endTarget,startPlayer,endPlayer,apex:clearancePlan.apex});
  if(debug)renderer.domElement.dataset.journeyApex=clearancePlan.apex.toFixed(3);
  journeyDestination=id;clearInput();player.visible=false;contact.visible=false;
  // The departure landmark is no longer usable during the flight.
  nearest=null;nearestDistance=Infinity;
  notifyFrame();
  options.onSecret('');
 }
 function hideParticles(){prologue?.hide();}
 const prologueBlack=new THREE.Color('#05070b'),landSky=new THREE.Color('#647f95');
 const arrivalLightingScene=new THREE.Scene();
 function revealWorld(amount:number,travel=1){
  const firstReveal=ready&&mode==='prologue'&&worldReveal===0&&amount>0;
  ridgeHandoff.setReveal(mode==='prologue'?amount:1,autoArrival());
  worldReveal=amount;
  world?.setReveal(amount,travel);
  (scene.background as THREE.Color).copy(prologueBlack).lerp(landSky,amount);
  sky.visible=amount>0||openingSky.value.x>0;
  skyReveal.value=amount;
  player.visible=amount>0;
  contact.visible=amount>0;
  dust.visible=amount>.8;
  // Three submits shadows before refreshing the scene lights. Synchronize
  // the revealed valley lights without compiling meshes or drawing a frame.
  if(firstReveal)renderer.compile(arrivalLightingScene,camera,scene);
 }
 // Use the destination format and coverage of the first visible world draw.
 // A single-sample RGBA target leaves the driver's High MSAA pipeline cold.
 // The temporary world is restored before any asynchronous work continues.
 async function prepareBeforeReady(){
  const sceneBuffer=composer.writeBuffer;
  const target=new THREE.WebGLRenderTarget(1,1,{
   type:sceneBuffer.texture.type,
   format:sceneBuffer.texture.format===THREE.RGBFormat?THREE.RGBFormat:THREE.RGBAFormat,
   samples:sceneBuffer.samples,
   resolveDepthBuffer:false,resolveStencilBuffer:false,
  });
  const arrivalTarget=temporalAvailable&&temporalInArrival?new THREE.WebGLRenderTarget(1,1,{
   type:THREE.UnsignedInt101111Type,
   format:THREE.RGBFormat,
   depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType),
  }):undefined;
  const view=camera.clone();view.fov=WALK_CAMERA.fov;view.updateProjectionMatrix();
  const aim=new THREE.Vector3(SPAWN.x,terrainHeight(SPAWN.x,SPAWN.z)+WALK_CAMERA.aimHeight,SPAWN.z);
  setWalkEye(view.position,aim,0,WALK_CAMERA.pitch,WALK_CAMERA.distance,shoulder);
  setWalkAim(aim,aim,0,view.position,shoulder);view.lookAt(aim);view.updateMatrixWorld(true);
  const geometryUploader=createGeometryUploader(renderer,target,view);
  const started=performance.now();let uploaded=0,stageStarted=started,lastStage='waiting',milestone=0;
  const stageTimes:Record<string,number>={};
  const publish=(stage:string)=>{
   if(stage!==lastStage)loadWatchdog.progress('scene-stage',++milestone);
   const now=performance.now();stageTimes[lastStage]=(stageTimes[lastStage]??0)+now-stageStarted;stageStarted=now;lastStage=stage;
   loadDiagnostics?.mark(`prepare-${stage}`);
   if(debug)host.dataset.scenePreparation=JSON.stringify({stage,elapsedMs:now-started,uploaded,stageTimes});
  };
  // Report finished work, not frames spent waiting for the driver.
  const loading=(value:number)=>{
   const percent=Math.floor(value*100);
   if(percent<=Math.round(lastLoad*100))return;
   lastLoad=percent/100;prologue?.setLoading(lastLoad);options.onLoading(lastLoad);
  };
  // Larger batches are safe under the entry painting. Keep interactive
  // title frames short once the player starts holding Space.
  const batchLimit=()=>options.coveredTitle&&mode==='title'&&!previewing&&!previewRequested?40:12;
  const nextFrame=()=>new Promise<void>((resolve,reject)=>{
   const signal=preparationAbort.signal;
   if(signal.aborted){reject(signal.reason);return;}
   const abort=()=>{cancelAnimationFrame(frame);reject(signal.reason);};
   const frame=requestAnimationFrame(()=>{signal.removeEventListener('abort',abort);resolve();});
   signal.addEventListener('abort',abort,{once:true});
  });
  const withWorld=<T,>(operation:()=>T):T=>{
   const previousTarget=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
   const previousReveal=worldReveal,background=(scene.background as THREE.Color).clone();
   const states:Array<{object:THREE.Object3D;visible:boolean;frustumCulled:boolean}>=[];
   scene.traverse(object=>states.push({object,visible:object.visible,frustumCulled:object.frustumCulled}));
   try{
    revealWorld(1);
    for(const {object} of states)object.frustumCulled=false;
    const particles=scene.getObjectByName('ExpeditionParticleField');if(particles)particles.visible=false;
    scene.updateMatrixWorld(true);renderer.setRenderTarget(target);
    return operation();
   }finally{
    revealWorld(previousReveal);(scene.background as THREE.Color).copy(background);
    for(const {object,visible,frustumCulled} of states){object.visible=visible;object.frustumCulled=frustumCulled;}
    renderer.setRenderTarget(previousTarget,face,level);
   }
  };
  const warmWorldDraws=async()=>{
   const drawables:THREE.Object3D[]=[];
   const lights:THREE.Light[]=[];
   withWorld(()=>{
    scene.traverseVisible(object=>{
     if(!object.layers.test(view.layers))return;
     if(object instanceof THREE.Light)lights.push(object);
     else if(object instanceof THREE.Mesh||object instanceof THREE.Line||
        object instanceof THREE.Points||object instanceof THREE.Sprite)drawables.push(object);
    });
   });

   const layer=30;
   const stagedDepth=desktopAuto()&&stageShadowPrograms;
   const depthWarmup:{map:typeof sun.shadow.map}={map:null};
   let offset=0,depthBatch=2;
   try{while(offset<drawables.length){
    await nextFrame();
    const title=mode==='prologue'&&transitionPhase!=='transit';
    // Keep the same first eight depth casters as the original warm-up, but
    // let their first program validation span smaller draws during the title.
    const firstDepthBatch=title&&offset<8;
    const batchSize=stagedDepth?depthBatch:firstDepthBatch?2:title?8:24;
    const deferSky=deferFirstSkyWarmup&&desktopAuto()&&firstDepthBatch;
    const start=performance.now();
    withWorld(()=>{
     const members=[...lights,...drawables.slice(offset,offset+batchSize)];
     const masks=members.map(object=>object.layers.mask);
     const viewMask=view.layers.mask;
     const shadows=renderer.shadowMap, shadowAuto=shadows.autoUpdate;
     const shadowPending=shadows.needsUpdate;
     const sunShadow=sun.shadow;
     const originalMap=sunShadow.map,originalWidth=sunShadow.mapSize.x,originalHeight=sunShadow.mapSize.y;
     const originalAuto=sunShadow.autoUpdate,originalPending=sunShadow.needsUpdate;
     try{
      for(const object of members){
       // Leave the sky to the existing full-scene bake. This early batch
       // can allocate depth without its first driver draw on a title frame.
       if(!deferSky||object!==sky)object.layers.enable(layer);
      }
      view.layers.set(layer);
      // A real depth texture keeps the receiver programs warm. Once it
      // exists, these 1px color draws can share it. The next preparation
      // stage still draws the complete map before terrain can appear.
      if(stagedDepth){
       // Run the real PCF depth materials for only this batch. Three creates
       // the temporary map with the same format as the production map.
       sunShadow.map=depthWarmup.map;
       sunShadow.mapSize.setScalar(16);
       sunShadow.autoUpdate=shadows.autoUpdate=true;
      }else if(!firstDepthBatch&&sunShadow.map?.depthTexture&&!shadows.needsUpdate&&!sunShadow.needsUpdate){
       shadows.autoUpdate=false;
      }
      renderer.render(scene,view);
     }finally{
      if(stagedDepth){
       depthWarmup.map=sunShadow.map;
       if(depthWarmup.map)depthWarmup.map.texture.name='Preparation.shadow';
       sunShadow.map=originalMap;
       sunShadow.mapSize.set(originalWidth,originalHeight);
       sunShadow.autoUpdate=originalAuto;
       sunShadow.needsUpdate=originalPending;
       shadows.needsUpdate=shadowPending;
      }
      shadows.autoUpdate=shadowAuto;
      for(const [index,object] of members.entries())object.layers.mask=masks[index];
      view.layers.mask=viewMask;
     }
    });
    offset=Math.min(drawables.length,offset+batchSize);
    loadWatchdog.progress('scene-draws',offset);
    loading(.95+.04*offset/drawables.length);
    if(stagedDepth){
     const cost=Math.max(.25,performance.now()-start);
     depthBatch=clamp(Math.floor(batchSize*5/cost),1,Math.min(batchLimit(),batchSize+2));
    }
   }}finally{depthWarmup.map?.dispose();}
  };
  const warmDeparturePost=async()=>{
   const scratch=new THREE.WebGLRenderTarget(2,2,{type:THREE.HalfFloatType,depthBuffer:false});
   const passes=[bloom,bloomOutput,outputPass].filter(pass=>pass.enabled);
   try{
    // Impact and FXAA are terminal passes. Start their display programs
    // without drawing or linking unused linear render-target variants.
    const display=[impactPass.material];
    if(fxaa.enabled)display.push(fxaa.material);
    const fullscreenPrograms=linkFullscreenMaterials(display,view,350)
     .catch(()=>loadDiagnostics?.mark('prepare-post-using-draw'));
    for(const pass of passes){
     await nextFrame();
     const previousTarget=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
     const wasScreen=pass.renderToScreen;
     const {width,height}=composer.readBuffer;
     try{
      pass.renderToScreen=false;
      if(pass===bloom)bloom.setSize(2,2);
      pass.render(renderer,scratch,target,0,false);
     }finally{
      if(pass===bloom)bloom.setSize(width,height);
      pass.renderToScreen=wasScreen;
      renderer.setRenderTarget(previousTarget,face,level);
     }
    }
    await fullscreenPrograms;
   }finally{scratch.dispose();}
  };
  loading(.86);
  try{
   await prepareScene({
    signal:preparationAbort.signal,nextFrame,
    compile:async()=>{
     const signal=preparationAbort.signal;
     try{
      const objects:THREE.Object3D[]=[];
      scene.traverse(object=>{
       if(object instanceof THREE.Mesh||object instanceof THREE.Points||
          object instanceof THREE.Line||object instanceof THREE.Sprite)objects.push(object);
      });
      let compiled=0, batchSize=1;
      const compileBatch=new THREE.Group();
      while(compiled<objects.length){
       await nextFrame();
       withWorld(()=>{
        if(useBatchedWorldCompile&&desktopAuto()){
         const end=Math.min(objects.length,compiled+batchSize);
         // This compile-only collection borrows the existing drawables.
         // The real scene supplies lights and remains their parent.
         compileBatch.traverse=visit=>{
          for(let index=compiled;index<end;index++)visit(objects[index]);
         };
         const start=performance.now();
         renderer.compile(compileBatch,view,scene);
         const cost=Math.max(.25,performance.now()-start);
         batchSize=clamp(Math.floor((end-compiled)*3/cost),1,Math.min(batchLimit(),batchSize+4));
         compiled=end;
         return;
        }
        const deadline=performance.now()+3;
        do renderer.compile(objects[compiled++],view,scene);
        while(compiled<objects.length&&performance.now()<deadline);
       });
       loadWatchdog.progress('scene-compile',compiled);
       loading(.86+.05*compiled/objects.length);
      }
      await withWorld(()=>compileScene({
       renderer,scene:arrivalLightingScene,targetScene:scene,camera:view,signal,timeoutMs:SCENE_COMPILE_WAIT_MS,
      }));
     }catch(error){
      if(signal.aborted||!(error instanceof Error)||error.name!=='TimeoutError')throw error;
      // Some drivers take longer to report parallel completion. The offscreen
      // bake below still draws the world and lets the driver finish linking.
      loadDiagnostics?.mark('prepare-compile-using-draw');
     }
    },
    resources:()=>[...collectStartupGeometry(scene),...collectStartupTextures(scene)],
    upload:resource=>{
     if(resource instanceof THREE.BufferGeometry)geometryUploader.upload(resource);
     else renderer.initTexture(resource);
     loadWatchdog.progress('scene-resources',++uploaded);
    },
    onProgress:fraction=>loading(.91+fraction*.04),
    onStage:publish,
    bake:async()=>{
     loadDiagnostics?.mark('prepare-world-draws');
     await warmWorldDraws();
     await nextFrame();
     withWorld(()=>{
      shadowCache.prepare(view,useShadowCache);
      if(!shadowCache.snapshot().active)renderer.render(scene,view);
      shadowCache.prepare(view,false);
     });
     await nextFrame();
     withWorld(()=>{
      // Exercise the same cached static depth and animated casters used on
      // arrival. With no usable cache this still warms the normal shadow pass.
      shadowCache.prepare(view,useShadowCache);
      try{
       sun.shadow.needsUpdate=true;
       renderer.render(scene,view);
      }finally{shadowCache.prepare(view,false);}
     });
     await nextFrame();
     withWorld(()=>{
      const field=scene.getObjectByName('ExpeditionParticleField');
      if(arrivalTarget){
       const {autoUpdate,needsUpdate}=renderer.shadowMap;
       renderer.shadowMap.autoUpdate=renderer.shadowMap.needsUpdate=false;
       // The field shares the actual packed buffer and depth format at landing.
       if(field)field.visible=true;
       try{renderer.setRenderTarget(arrivalTarget);renderer.render(scene,view);}
       finally{
        renderer.shadowMap.autoUpdate=autoUpdate;renderer.shadowMap.needsUpdate=needsUpdate;
       }
      }
      // The sky-only and HDR blend programs are also used on the first ridge.
      const stars=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:!arrivalTarget});
      try{
       if(field)field.visible=true;
       ridgeHandoff.warmImmediateComposite(renderer,stars,target);
      }finally{stars.dispose();}
     });
     // The metal shot has a separate compositor. Prime the flight passes
     // in small offscreen draws before the player can release the name.
     if(!mobile&&mode==='prologue'&&transitionPhase!=='transit')await warmDeparturePost();
    },
   });
  }finally{geometryUploader.dispose();arrivalTarget?.dispose();target.dispose();}
 }
 function ensurePrologue(){
  if (prologue) return prologue;
  prologue=createPrologue({scene,camera,renderer,host,mobile,effectPixelRatio,dawnGrainFastPath,unlitParticleProgram,lowOpening:qualityMode==='low',wordmark:options.wordmark,openingTypeface:options.openingTypeface,discoveries:found,formationTargets:world?.formationTargets,openingAudioPending:()=>!previewing&&audio.openingAudioPending(),onIntroCue:event=>{if(!previewing)audio.introCue(event);},onIntroFlyby:audio.introFlyby,onIntroShimmer:audio.introShimmer,onIntroFlight:audio.introFlight,onIntroCharge:audio.introCharge,onIntroEnd:audio.endIntro,onNameError:()=>{if(!disposed&&!fatal)options.onNameError?.(options.locale==='zh'?'金属序章资源暂时无法加载。可以先阅读文字版，或重试 3D 世界。':'The opening assets did not load. You can read the text edition or retry the 3D world.');},onTrailLight:(point,amount)=>world?.setSurveyLight(point,amount),onNameReady:()=>{if(disposed||fatal)return;nameReady=true;options.onNameReady?.();if(ready&&desktopAuto())ridgeHandoff.preparePointVisibility();},canRevealLand:()=>ready&&!disposed&&!fatal,onReveal:revealWorld,onSky:(amount,travel)=>{
   openingSky.value.set(amount,travel);sky.visible=worldReveal>0||amount>0;
  },playCue:kind=>{
   if(previewing)return;
   audio.play(`prologue-${kind}`);
   if(kind==='arch'&&!found.size)options.onSignal?.('arch');
  },onGrainMotion:audio.followGrains,onShortBurst:count=>options.onPrologueShortBurst?.(count),onPhase:(phase,amount)=>{transitionPhase=phase;transitionProgress=amount;if(phase==='transit')requestFullQuality();if(!previewing)options.onPrologue?.(phase,amount);},onComplete:landed=>{
   requestFullQuality();
   if(previewing)return;
   firstArrivalStrideUntil=landed?elapsed+.75:0;
   revealWorld(1);mode='explore';camBlend=1;avatarYaw=0;
   lookTarget.set(player.position.x,player.position.y+WALK_CAMERA.aimHeight,player.position.z);
   setWalkAim(smoothLook,lookTarget,yaw,camera.position,shoulder);bloom.enabled=usesHighQuality(qualityMode);perf.resetWarmup();frameProfiler?.reset();updateNearest();options.onPrologueComplete?.();
  }});
  ridgeHandoff.addSkySource(prologue.particles);
  prologue.setParticleBudget(qualityState.particleScale,qualityMode);
  return prologue;
 }
 function startPrologue(spaceHeld=false,pointer:OpeningPointer|null=null){
  if(!nameReady||disposed||fatal)return;
  openingDraws=0;
  delete host.dataset.openingPresented;
  transitionProfile?.reset();
  cancelJourney();
  clearInput();mode='prologue';paused=false;scan.visible=false;
  player.position.set(SPAWN.x,playerGround(SPAWN.x,SPAWN.z),SPAWN.z);jumpHeight=0;velocityY=0;grounded=true;
  yaw=0;pitch=WALK_CAMERA.pitch;zoom=WALK_CAMERA.distance;camera.fov=PROLOGUE_FOV;camera.updateProjectionMatrix();
  perf.resetWarmup();frameProfiler?.reset();bloom.enabled=qualityMode!=='low';audio.pause(hidden||previewing);
  const opening=ensurePrologue();
  if(pointer||spaceHeld)void audio.unlock();
  opening.start(audio.canCueOpening,previewing);
  if(hidden)return;
  if(pointer){
   // From here ordinary canvas pointermove, pointerup and lostpointercapture
   // own the gesture, just as when it begins on the particles themselves.
   try {canvas.setPointerCapture(pointer.pointerId);} catch {return;}
   if(!canvas.hasPointerCapture(pointer.pointerId))return;
   activePointer=pointer.pointerId;
   opening.beginCharge(...prologuePointer(pointer),'pointer');
  }else if(spaceHeld)opening.beginCharge(0,0);
 }
 function closeIntroPreview(){
  introPreview?.dispose();
  introPreview=undefined;
  previewing=false;
  resetHistory();
  showTitle();
  options.onIntroPreviewExit?.();
  syncWorldAudio();
 }
 function tryIntroPreview(){
  if(!previewRequested||previewLoading||!ready||!nameReady||mobile||!prologue||
     (mode!=='title'&&mode!=='prologue'))return;
  previewRequested=false;
  previewLoading=true;
  const opening=prologue;
  if(process.env.NODE_ENV==='development')void import('./intro-preview').then(({createIntroPreview})=>{
   if(disposed||fatal||(mode!=='title'&&mode!=='prologue'))return;
   previewing=true;
   audio.endIntro(false);
   introPreview=createIntroPreview(host,opening,{
    reset(){resetHistory();startPrologue();},
    seek(){resetHistory();},
    close:closeIntroPreview,
   },matchMedia('(prefers-reduced-motion: reduce)').matches);
  }).catch(error=>{
   if(previewing)closeIntroPreview();
   console.error('Could not open the intro timeline',error);
  }).finally(()=>{previewLoading=false;});
 }
 function start(view?:GroundView){
  if(!ready||disposed)return;
  requestFullQuality();
  cancelJourney();
  if(mode==='prologue'){prologue?.skip();return;}
  if(mode!=='explore'){perf.resetWarmup();frameProfiler?.reset();}
  if(mode==='finale'||mode==='title'){
   if(mode==='finale')resetHistory();
   // The ending camera sits above the arches. Resume at the player boom
   // instead of sweeping through their unwalkable overhead geometry.
   yaw=0;pitch=WALK_CAMERA.pitch;zoom=WALK_CAMERA.distance;camBlend=0;
   if(!mobile&&mode==='title'&&view&&Math.hypot(view.x,view.z)<=WORLD_RADIUS){
    // Resample the current terrain and reject old saves inside new scenery.
    const {x,z}=view;
    const foot=stepLocomotion({position:{x,y:playerGround(x,z),z},velocityY:0,dt:0,desiredDxDz:{x:0,z:0},
     groundHeight:playerGround,obstacles:allSolids,worldRadius:WORLD_RADIUS});
    if(foot.grounded&&!foot.moving){
     player.position.set(x,foot.position.y,z);
     yaw=view.yaw%(2*Math.PI);avatarYaw=view.facing%(2*Math.PI);
     pitch=clamp(view.pitch,WALK_CAMERA.upwardPitchLimit,.9);zoom=clamp(view.zoom,3.4,11);
     const deck=view.lookout;
     if(deck&&overlook&&Math.hypot((deck.x-LOOKOUT.x)/(LOOKOUT.rx-.65),(deck.z-LOOKOUT.z)/(LOOKOUT.rz-.65))<=1.000001){
      const pivot=player.position.clone();pivot.y+=WALK_CAMERA.aimHeight;
      resolveWalkEye(desiredCamera,pivot,zoom);
      setWalkAim(smoothLook,pivot,yaw,desiredCamera,shoulder,pitch);
      valley={point:player.position.clone(),eye:desiredCamera.clone(),aim:smoothLook.clone(),yaw,pitch};
      lastGround={...view,lookout:{...deck}};
      player.position.set(deck.x,LOOKOUT.y,deck.z);
      yaw=deck.yaw%(2*Math.PI);avatarYaw=deck.facing%(2*Math.PI);
      pitch=clamp(deck.pitch,WALK_CAMERA.upwardPitchLimit,.9);zoom=clamp(deck.zoom,3.4,11);
      overlook.aim(nextObjective(LOOKOUT,found));
     }
     updateNearest();
    }
   }
   lookTarget.set(player.position.x,player.position.y+WALK_CAMERA.aimHeight,player.position.z);
   resolveWalkEye(desiredCamera,lookTarget,valley?zoom*.71:zoom);
   camera.position.copy(desiredCamera);setWalkAim(smoothLook,lookTarget,yaw,camera.position,shoulder,pitch);camera.fov=WALK_CAMERA.fov;camera.updateProjectionMatrix();camera.lookAt(smoothLook);
  }
  mode='explore';bloom.enabled=usesHighQuality(qualityMode);paused=false;finaleTime=0;hideParticles();revealWorld(1);player.visible=true;audio.followAir(1);audio.pause(hidden);void audio.unlock().then(()=>audio.play('enter'));
 }
 function showTitle(){
  if(disposed)return;
  cancelJourney();
  const wasTitle=mode==='title';mode='title';bloom.enabled=qualityMode!=='low';perf.resetWarmup();frameProfiler?.reset();clearInput();jumpHeight=0;velocityY=0;grounded=true;player.position.y=playerGround(player.position.x,player.position.z);finaleTime=0;camBlend=0;
  if(!wasTitle)ensurePrologue().previewLoading();
  ensurePrologue().setLoading(ready?1:lastLoad);revealWorld(0);audio.play('prologue-cancel');audio.followAir(0);
 }
 function restart(){lastGround=undefined;cancelJourney();found.clear();returnLit=false;world?.clearReturnSignal();firstSignalHeard=false;clearSonar();clearInput();player.position.set(SPAWN.x,playerGround(SPAWN.x,SPAWN.z),SPAWN.z);jumpHeight=0;velocityY=0;grounded=true;jumpRequested=false;yaw=0;pitch=WALK_CAMERA.pitch;zoom=WALK_CAMERA.distance;avatarYaw=0;camBlend=0;lastScan=-5;lastInteract=elapsed-.51;start();updateNearest();}
 function interact(){
  if(mode!=='explore'||paused||journey||elapsed-lastInteract<.5)return;
  if(flight){
   if(flight.landOnBridge()){
    valley??={point:flight.origin.clone(),eye:landingEye.clone(),aim:landingAim.clone(),yaw,pitch};
    const pivot=flight.touchdown.clone();pivot.y+=WALK_CAMERA.aimHeight;
    setWalkEye(landingEye,pivot,Math.PI,overlookPitch,zoom*.71,shoulder);
    setWalkAim(landingAim,pivot,Math.PI,landingEye,shoulder,overlookPitch);
    options.onFlight?.(flight.readout());
    return;
   }
   const destination=flight.landAtStation();
   if(destination){
    stationView(destination,flight.touchdown,landingEye,landingAim);
    options.onFlight?.(flight.readout());
   }
   return;
  }
  lastInteract=elapsed;updateNearest();
  if(!nearest||!stationInRange(nearest,player.position,nearestDistance,8.7))return;
  if(nearest==='beacon'){
   if(found.size>=3)finish();
   else options.onSecret(options.locale==='zh'?'先唤醒三枚信标，归途之门才会开启。':'Awaken all three beacons to open the way home.');
  }else{markFound(nearest);audio.play('button');options.onInteract(nearest);}
 }
 function pulse(origin: {x:number;z:number}=player.position){
  if(mode!=='explore'||paused||journey||flight||elapsed-lastScan<SONAR_COOLDOWN)return;
  const {x,z}=origin;
  if(!emitSonarPulse(sonarPulses,x,z))return;
  lastScan=elapsed;scanAge=0;scan.visible=true;
  scheduleSonarDiscoveries(sonarDiscoveries,PLACES,found,x,z,elapsed);
  if(!firstSignalHeard&&!found.size&&inFirstSignalRange(player.position)){
   const toDial=Math.hypot(x-WAYFINDER_POSITION.x,z-WAYFINDER_POSITION.z)/SONAR_SPEED;
   if(toDial<SONAR_PULSE_LIFETIME)firstSignalAt=Math.min(firstSignalAt,elapsed+toDial);
  }
  audio.play('scan');
  scanTimes.push(elapsed);
  if(scanTimes.length>3)scanTimes.shift();
  if(scanTimes.length===3 && elapsed-scanTimes[0]<3.8){
   scheduleSonarEcho(sonarEcho,x,z,(elapsed-scanTimes[0])/2);
   scanTimes.length=0;
  }
 }
 function jump(){if(mode==='explore'&&!paused&&!journey&&!flight&&grounded)jumpRequested=true;}
 function travel(id:PlaceId){
  const place=PLACES.find(p=>p.id===id);
  if(!place||!ready||mode==='finale'||mode==='prologue')return;
  lastInteract=elapsed-.51;
  if(flight&&!flight.waiting){
   if(flight.flyTo(place))options.onFlight?.(flight.readout());
   return;
  }
  requestFullQuality();
  if(mode==='title')start();
  if(mode==='explore')beginJourney(id);
 }
 const journalAt=6.5;
 let finaleView:ReturnType<typeof finaleComposition>|undefined;
 function finish(){
  if(found.size<3||mode==='finale')return;
  cancelJourney();
  clearInput();mode='finale';bloom.enabled=qualityMode!=='low';paused=false;finaleTime=0;scan.visible=false;audio.play('button');
  resizeBuffers(visibleSize.x,visibleSize.y,qualityState.ratio);
  finaleView=undefined;
  returnLit=false;
  world?.clearReturnSignal();
  options.onBeaconRelay?.(0);
  ensurePrologue().beginFinale(new THREE.Vector3(FINALE_ANCHOR.x,FINALE_ANCHOR.y,FINALE_ANCHOR.z));
 }
 function onKey(e:KeyboardEvent){
  // Let the OS, browser and input method own their shortcuts. Always
  // accept keyup: a modifier can be pressed after movement starts.
  if(e.type==='keydown'&&(e.metaKey||e.ctrlKey||e.altKey||e.isComposing))return;
  if(development&&e.type==='keydown'&&e.code==='Backquote'&&!e.repeat&&
     (mode==='title'||mode==='prologue')&&!mobile&&!(e.target instanceof Element&&e.target.closest('textarea,[contenteditable=true],dialog,input:not([type=range])'))){
   e.preventDefault();
   if(introPreview)introPreview.togglePanel();
   else if(!previewLoading)previewRequested=true;
   return;
  }
  if(previewing)return;
  if(movementCodes.has(e.code)&&!e.repeat&&!(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable=true]')))recordInput(e.type,e.code);
  if(e.type==='keyup'){keys.delete(e.code);if(mode==='prologue'&&e.code==='Space')prologue?.endCharge();return;}
  // WebKit may still address the former modal while its focus is returning.
  const target=e.target;if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable=true],dialog[open]'))return;
  if(e.code==='Space'&&target instanceof Element&&target.closest('button,a,[role=button]'))return;
  if(paused||journey)return;
  if(mode==='prologue'){
   if(e.code==='Space'){
    e.preventDefault();
    if(!e.repeat){void audio.unlock();prologue?.beginCharge(0,0);}
   }else if(movementCodes.has(e.code)){
    // Remember physical holds throughout the prologue. Locomotion still
    // begins in explore; an earlier keyup or blur clears the hold.
    if(transitionPhase==='transit')e.preventDefault();
    keys.add(e.code);
   }
   return;
  }
  if(mode!=='explore')return;
  if((e.code==='KeyF'||(e.code==='KeyQ'&&flight))&&!e.repeat){
   void toggleFlight(e.code==='KeyQ');return;
  }
  if(movementCodes.has(e.code)&&!e.code.startsWith('Shift')){
   e.preventDefault();
   if((flight?.waiting||summoning)&&!e.repeat)endFlight('depart');
   // A quick tap can be released before the next simulation step.
   if(flight?.guided&&e.code!=='Space'){
    if(e.repeat)return;
    flight.guide=undefined;
   }
  }
  keys.add(e.code);
  if(e.repeat)return;
  void audio.unlock();
  if(e.code==='KeyE')interact();
  if(e.code==='KeyQ')pulse();
  if(e.code==='Space')jump();
 }
 let activePointer:number|null=null,px=0,py=0;
 function prologuePointer(e:OpeningPointer):[number,number]{const r=host.getBoundingClientRect();return [(e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2];}
 let exploreGesture:ExplorePointerGesture|null=null;
 function down(e:PointerEvent){
  if(previewing)return;
  if(e.button!==0||activePointer!==null||paused||journey||!['explore','prologue'].includes(mode))return;
  clearSurvey();recordInput('pointerdown');void audio.unlock();
  activePointer=e.pointerId;px=e.clientX;py=e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
  if(mode==='prologue')prologue?.beginCharge(...prologuePointer(e),'pointer');
  else if(!mobile&&e.pointerType==='mouse')exploreGesture=beginExplorePointer(px,py,e.timeStamp);
 }
 function movePointer(e:PointerEvent){
  if(previewing)return;
  if(paused||journey)return;
  if(mode==='prologue'){
   if(activePointer===null||activePointer===e.pointerId)
    prologue?.movePointer(...prologuePointer(e),e.pointerType==='mouse'||e.pointerType==='pen');
   return;
  }
  if(activePointer===null){aimSurvey(e);return;}
  if(e.pointerId!==activePointer)return;
  if(exploreGesture){
   moveExplorePointer(exploreGesture,e.clientX,e.clientY);
   if(exploreGesture.maxDistance<=EXPLORE_TAP_MAX_DISTANCE)return;
  }
  look((e.clientX-px)*.004,(e.clientY-py)*.003);px=e.clientX;py=e.clientY;
 }
 function up(e:PointerEvent){
  if(e.pointerId!==activePointer)return;
  recordInput(e.type);activePointer=null;
  const gesture=exploreGesture;exploreGesture=null;
  if(e.type==='pointercancel'){clearSurvey();if(mode==='prologue')prologue?.cancelCharge();return;}
  if(mode==='prologue'){
   prologue?.movePointer(...prologuePointer(e),false);
   prologue?.endCharge('pointer');
   return;
  }
  if(mode!=='explore'||paused||journey||flight)return;
  aimSurvey(e);
  if(gesture&&canvas.hasPointerCapture(e.pointerId)&&endExplorePointer(gesture,e.clientX,e.clientY,e.timeStamp)&&setSurveyPointer(e)){
   // Resolve the release coordinates against the actual camera, even when
   // the last hover sample was throttled or the mouse never moved first.
   camera.updateMatrixWorld();pickSurveySurface();
   if(surveyValid)pulse(surveyTarget);
  }
 }
 function enterPointer(e:PointerEvent){if(activePointer===null)aimSurvey(e);}
 function leavePointer(){clearSurvey();if(mode==='prologue')prologue?.leavePointer();}
 function lostPointer(e:PointerEvent){if(activePointer===e.pointerId){activePointer=null;exploreGesture=null;clearSurvey();if(mode==='prologue')prologue?.cancelCharge();}}
 function look(x:number,y:number){
  if(journey)return;
  if(flight){flight.orbit-=x;flight.tilt=clamp(flight.tilt+y*10,-7.6,7.6);return;}
  yaw-=x;
  pitch=clamp(pitch+y,mobile?WALK_CAMERA.minimumOrbitPitch:WALK_CAMERA.upwardPitchLimit,.9);
 }
 function wheel(e:WheelEvent){
  if(mode!=='explore'||paused||journey||e.ctrlKey||e.metaKey)return;
  if(flight&&flight.approach<1)return;
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
  if(flight)flight.zoom=clamp(flight.zoom-delta/820,0,1);
  else zoom=clamp(zoom+delta*.004,3.4,11);
 }
 function clearInput(){clearSurvey();recordInput('clear');keys.clear();stick.x=stick.y=0;driveSpeed=0;firstArrivalStrideUntil=0;firstArrivalContact=false;sprint=false;jumpRequested=false;activePointer=null;exploreGesture=null;if(mode==='prologue'&&!previewing){prologue?.leavePointer();prologue?.cancelCharge();}}
 // Reading a station happens at its physical site. Let its newly struck
 // discovery chord decay while the player and world simulation are still.
 function syncWorldAudio(){audio.pause(hidden||previewing||(paused&&!inspection));}
 function visibility(){hidden=document.hidden;loadWatchdog.setHidden(hidden);prologue?.setReleasePaused(hidden);perf.resetWarmup();frameProfiler?.reset();clearInput();if(hidden){saveGround();audio.cancelRecording();introPreview?.pause();}syncWorldAudio();clock.getDelta();}
 const canvas=renderer.domElement;
 canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',movePointer);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('pointerenter',enterPointer);canvas.addEventListener('pointerleave',leavePointer);canvas.addEventListener('lostpointercapture',lostPointer);canvas.addEventListener('wheel',wheel,{passive:false});
 window.addEventListener('keydown',onKey);window.addEventListener('keyup',onKey);window.addEventListener('blur',clearInput);document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',saveGround);
 const contextLost=(e:Event)=>{e.preventDefault();saveGround();frameProfiler?.contextLost();reportFatal(options.locale==='zh'?'图形设备已中断。作品内容仍可阅读，也可以点击下方按钮重试探索。':'Graphics interrupted. Your projects remain readable; use the button below to retry exploration.');};canvas.addEventListener('webglcontextlost',contextLost);
 // Changing the drawing buffer clears the last frame. Repaint only on
 // demand without stepping the world, flight timer or animation mixers.
 function redrawPausedScene(){
  if(!paused||!ready||disposed||fatal||inspection||mode!=='explore')return;
  resetHistory();
  shadowCache.prepare(camera,useShadowCache);
  if(bloomOutput.enabled)bloomOutput.setBloomTexture(bloom.enabled?bloom.getBloomTexture():null);
  drawComposer();
 }
 const resize=new ResizeObserver(()=>{
  if(disposed)return;
  clearSurvey();
  const w=host.clientWidth,h=host.clientHeight;
  if(!w||!h)return;
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  resizeBuffers(w,h,qualityState.ratio);
  updateFXAA();
  redrawPausedScene();
 });
 resize.observe(host);
 camera.position.set(18,12.5,39);smoothLook.set(-4,4,-24);camera.lookAt(smoothLook);
 function tick(){if(disposed)return;arrivalDraws=0;raf=requestAnimationFrame(tick);const realDt=clock.getDelta(),dt=Math.min(realDt,.05);if(debug)debugElapsed+=realDt;const debugFrame=debug&&debugElapsed>=.1;if(debugFrame)debugElapsed=0;if(debugFrame){canvas.dataset.audio=audio.state();canvas.dataset.uiAudio=JSON.stringify(audio.uiState());canvas.dataset.paused=String(paused);canvas.dataset.camera=camera.position.toArray().map(n=>n.toFixed(2)).join(',');}if(hidden||fatal)return;if(paused){if(inspection)renderInspection(dt);return;}
  const travelling=Boolean(journey);
  if(journey){
   journey=advanceJourney(journey,dt);
   const {camera:eye,target,foliageDepth}=sampleJourney(journey);
   camera.position.set(eye.x,eye.y,eye.z);
   smoothLook.set(target.x,target.y,target.z);
   world?.setCameraSightline(foliageDepth,'travel');
   player.visible=false;contact.visible=false;
   if(journeyDone(journey))finishJourney();
  }
  if(debug&&ready&&mode==='explore'){perf.record(realDt);perfTick+=realDt;if(perfTick>=1){perfTick=0;canvas.dataset.performance=JSON.stringify(perf.snapshot());if(frameProfiler)canvas.dataset.frameProfile=JSON.stringify(frameProfiler.snapshot());}}elapsed+=dt;fpsFrames++;fpsTime+=realDt;if(fpsTime>=1){fps=Math.round(fpsFrames/fpsTime);fpsFrames=0;fpsTime=0;}
  if(development)tryIntroPreview();
  if(!previewing&&sonarDiscoveries.size)advanceSonarDiscoveries(sonarDiscoveries,elapsed,markFound);
  const traceStart=transitionProfile?performance.now():0;
  frameProfiler?.beginFrame();
  try{textureUploads?.flush(4);}catch{reportFatal(options.locale==='zh'?'材质上传失败，可以阅读文字版或重试探索。':'Texture upload failed. Read the text edition or retry exploration.');return;}
  if(debugFrame&&textureUploads)host.dataset.textureUploads=JSON.stringify(textureUploads.snapshot());
  let moving=false,travelSpeed=0,turnError=0,landed=false;const running=sprint||keys.has('ShiftLeft')||keys.has('ShiftRight');
  const requestedGait=running?'Run':'Walk';
  if(mode==='explore'&&!paused&&!travelling&&!flight){
   let mx=stick.x+(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0);
   let mz=stick.y+(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0);
   const mag=Math.hypot(mx,mz);moving=mag>.08;
   direction.set(0,0,0);
   if(moving){mx/=mag;mz/=mag;direction.set(mx*Math.cos(yaw)-mz*Math.sin(yaw),0,-mx*Math.sin(yaw)-mz*Math.cos(yaw));}
   driveSpeed=moving?THREE.MathUtils.damp(driveSpeed,gaitSpeed(requestedGait)*Math.min(1,mag),20,dt):0;
   const forwardAlignment=-direction.x*Math.sin(avatarYaw)-direction.z*Math.cos(avatarYaw);
   const strideSpeed=grounded&&!jumpRequested?driveSpeed*gaitTurnScale(forwardAlignment):driveSpeed;
   const motion=stepLocomotion({position:player.position,velocityY,dt,desiredDxDz:{x:direction.x*strideSpeed,z:direction.z*strideSpeed},jumpRequested,groundHeight:playerGround,obstacles:allSolids,worldRadius:valley?Infinity:WORLD_RADIUS});
   if(valley){
    const p=motion.position,dx=p.x-LOOKOUT.x,dz=p.z-LOOKOUT.z;
    const edge=Math.hypot(dx/(LOOKOUT.rx-.65),dz/(LOOKOUT.rz-.65));
    if(edge>1){p.x=LOOKOUT.x+dx/edge;p.z=LOOKOUT.z+dz/edge;}
   }
   const dx=motion.position.x-player.position.x,dz=motion.position.z-player.position.z;
   if(valley)motion.moving=Math.hypot(dx,dz)>1e-5;
   if(motion.moving&&dt>0){
    travelSpeed=Math.hypot(dx,dz)/dt;
    const turn=Math.atan2(dx,dz)+Math.PI-avatarYaw;
    turnError=Math.atan2(Math.sin(turn),Math.cos(turn));
    avatarYaw+=turnError*(1-Math.exp(-17*dt));
   }
   if(!grounded&&motion.grounded){
    impact=THREE.MathUtils.smoothstep(-velocityY,1.8,LOCOMOTION_CONSTANTS.jumpSpeed);
    landed=impact>.1;landingAge=0;
   }
   jumpRequested=false;moving=motion.moving;grounded=motion.grounded;velocityY=motion.verticalVelocity;player.position.set(motion.position.x,motion.position.y,motion.position.z);jumpHeight=Math.max(0,player.position.y-playerGround(player.position.x,player.position.z));
   rememberGround();
   if(grounded)animateCharacter(moving?requestedGait:'Idle');
   else if(isGait(currentAction)){
    const action=actions[currentAction],duration=action.getClip().duration;
    action.setEffectiveTimeScale(airborneStrideRate(currentAction,action.time/duration,duration));
   }
   if(model)model.rotation.y=avatarYaw;
   updateNearest();if(nearest&&stationInRange(nearest,player.position,nearestDistance,6.7))markFound(nearest);
  }else animateCharacter('Idle');
  const gait=moving&&grounded&&isGait(currentAction)?currentAction:undefined;
  const stride=gait?actions[gait]:undefined;
  const strideDuration=stride?.getClip().duration??1;
  const previousPhase=(stride?.time??0)/strideDuration;
  if(gait&&stride){
   const rate=gaitTimeScale(gait,travelSpeed);
   stride.setEffectiveTimeScale(rate);
   const fadingGait=gait==='Walk'?'Run':'Walk';
   const fadingStride=actions[fadingGait];
   if(fadingStride&&characterBlend.has(fadingStride)){
    // Sample the outgoing clip at the same support phase after this frame's
    // advance, so a quick switch back can keep its visible pose and clock.
    fadingStride.time=transferGaitPhase(fadingGait,gait,(stride.time+dt*rate)/strideDuration)*fadingStride.getClip().duration;
    fadingStride.setEffectiveTimeScale(0);
   }
  }
  if(flight)ridingPose?.restore();
  footing?.compress(0);
  if(!grounded||mode!=='explore'||flight||travelling)impact=0;
  landingAge+=dt;
  const cushion=impact*THREE.MathUtils.smootherstep(landingAge,0,.095)*(1-THREE.MathUtils.smootherstep(landingAge,.095,.34));
  if(spine)spine.quaternion.copy(torsoBase);
  if(gaze)gaze.quaternion.copy(headBase);
  for(const pose of airborneBones)pose.bone.quaternion.copy(pose.base);
  characterBlend.advance(dt);
  mixer?.update(dt);
  if(spine&&gaze){
   torsoBase.copy(spine.quaternion);headBase.copy(gaze.quaternion);
   // Look into a turn before the shoulders follow. Leave the planted feet to the clip.
   const walking=mode==='explore'&&!flight&&!travelling&&grounded;
   // Read the resolved path during a stride, including slides along walls.
   // Only an idle explorer looks around with the camera.
   const turn=moving?THREE.MathUtils.clamp(turnError*1.6,-1,1):Math.sin(yaw-avatarYaw);
   turnLead=THREE.MathUtils.damp(turnLead,walking?turn:0,moving?13:6,dt);
   lean=THREE.MathUtils.damp(lean,walking?Math.min(1,travelSpeed/7):0,walking&&moving?8:5,dt);
   if(walking||(!grounded&&!flight&&mode==='explore')){
    spine.rotateX(.19*cushion+.105*lean+.014*Math.sin(elapsed*2.1));
    spine.rotateZ(-turnLead*lean*.12);
    gaze.rotateY(.36*turnLead);
    gaze.rotateX(-.14*cushion-.079*lean-.012*Math.sin(elapsed*2.1-.4));
   }
  }
  const tuck=flight?.dismount?Math.sin(flight.dismount*Math.PI)**2:0;
  const lift=THREE.MathUtils.smoothstep(jumpHeight,0,.52);
  airbornePose=THREE.MathUtils.damp(airbornePose,!grounded?lift:tuck,velocityY<0?22:12,dt);
  for(const {bone,base,angle,arm} of airborneBones){
   base.copy(bone.quaternion);
   if(arm&&!flight)bone.rotateZ(angle*airbornePose-.21*cushion);
   else bone.rotateX((arm?-.12:angle)*airbornePose*(isGait(currentAction)?.46:1));
  }
  const stridePhase=(stride?.time??0)/strideDuration;
  const groundedStopDt=mode==='explore'&&grounded&&!moving&&!travelling&&!flight?dt:undefined;
  const strike=gait?crossedFootstrike(gait,previousPhase,stridePhase):undefined;
  footing?.update(gait,stridePhase,footSurface,groundedStopDt,firstArrivalContact?strike:undefined);
  if(cushion>0)footing?.compress(cushion*(gait?.075:.135));
  if(!gait||strike!==undefined)firstArrivalContact=false;
  // Use the lower boot on impact. The approaching stride can cross its
  // contact marker a frame later, so do not replay the sound or ripple.
  if(landed||(strike!==undefined&&(impact<=.1||landingAge>.12))){
   let contactFoot=strike??0;
   if(landed&&footing){
    const left=footing.toe(0,footstepPoint)?.y??Infinity;
    if((footing.toe(1,footstepPoint)?.y??Infinity)<left)contactFoot=1;
   }
   const measured=footing?.toe(contactFoot,footstepPoint)??player.position;
   const {x,z}=measured,side=contactFoot===0?-1:1;
   const stone=!!valley||(world?.stoneUnderfoot(x,z)??false);
   const water=world?.waterFootfall(measured,elapsed);
   const wet=water!==undefined;
   audio.step(stone,side*.08,running||landed,wet);
   if(debug)canvas.dataset.footstep=JSON.stringify({sequence:++footsteps,stone,wet,water,x,z,side});
  }
  contact.position.set(player.position.x,playerGround(player.position.x,player.position.z)+(valley?.055:.025),player.position.z);contact.scale.setScalar(1+jumpHeight*.12);
  if(mode!=='explore'||travelling)cameraReturn=0;
  if(flight)updateFlight(flight,dt);
  else if(mode==='explore'&&!travelling){
   mount?.updateDeparture(dt);
   camBlend=Math.min(1,camBlend+dt*.55);
   const aimY=player.position.y+WALK_CAMERA.aimHeight;const dist=zoom*(valley?.71:1)+(running&&moving?.8:0);
   lookTarget.set(player.position.x,aimY,player.position.z);
   // Keep the wide, level arrival shot. Over the first stretch of trail,
   // ease above the low rocks so the fork stays visible over the shoulder.
   const {smoothstep}=THREE.MathUtils;
   const approach=mobile?0:smoothstep(Math.hypot(player.position.x-SPAWN.x,player.position.z-SPAWN.z),1,8);
   // Recenter over the stones when approaching a station head-on. The
   // normal shoulder view can put a tree or a flower bed in front of the lens.
   const station=!mobile&&nearestDistance<17?PLACES.find(p=>p.id===nearest):undefined;
   const facing=station ? ((player.position.x-station.x)*Math.sin(yaw)
     +(player.position.z-station.z)*Math.cos(yaw))/Math.max(.1,nearestDistance) : 0;
   const lift=valley?0:approach*smoothstep(pitch,stationPitch,WALK_CAMERA.pitch);
   const focus=lift*smoothstep(facing,.5,.93)*(1-smoothstep(nearestDistance,9,17));
   const followPitch=pitch+lift*.15-focus*.30;
   const offset=shoulder*(1-focus);
   // The beacon sits behind a narrow gate. Keep the lens inside its pillars.
   const pullIn=station?.id==="beacon" ? .86 : .32;
   resolveWalkEye(desiredCamera,lookTarget,dist-(zoom-3.4)*pullIn*focus,yaw,followPitch,offset);

   if(!mobile)previousCameraEye.copy(camera.position);
   cameraReturn=Math.max(0,cameraReturn-dt);
   const followSpeed=camBlend<1?2.8:6-3.3*cameraReturn/CAMERA_RETURN_SECONDS;
   camera.position.lerp(desiredCamera,1-Math.exp(-dt*followSpeed));

   // The smoothed path can cut across a wall even when both endpoints are safe.
   // Prefer a nearby, collision-free short boom before hiding the explorer.
   const surface=world?.surfaceHeight??terrainHeight;
   const fraction=cameraClearanceFraction(lookTarget,camera.position,allSolids,surface);
   const visibleDistanceSq=CAMERA_VISIBLE_DISTANCE ** 2;
   let recoveredEye: ReturnType<typeof recoverShortCameraBoom>;
   if(!mobile&&(fraction<1||desiredCamera.distanceToSquared(lookTarget)<visibleDistanceSq)
      && camera.position.distanceToSquared(lookTarget)*fraction*fraction<visibleDistanceSq){
    recoveredEye=recoverShortCameraBoom(lookTarget,previousCameraEye,yaw,allSolids,surface);
   }
   if(recoveredEye){
    camera.position.copy(recoveredEye);
    cameraReturn=CAMERA_RETURN_SECONDS;
   }else camera.position.lerpVectors(lookTarget,camera.position,fraction);
   if(debugFrame)canvas.dataset.cameraRecovered=String(Boolean(recoveredEye));
   setWalkAim(walkAim,lookTarget,yaw,camera.position,offset,followPitch);
   smoothLook.lerp(walkAim,1-Math.exp(-dt*11));camera.fov=THREE.MathUtils.damp(camera.fov,running&&moving?WALK_CAMERA.sprintFov:WALK_CAMERA.fov,4,dt);camera.updateProjectionMatrix();
  }else if(mode==='finale'){
   const previous = finaleTime;
   finaleTime+=dt;
   const {x:width,y:height}=visibleSize;
   if(!finaleView||finaleView.width!==width||finaleView.height!==height||finaleView.fov!==camera.fov){
    finaleView=finaleComposition(width,height,camera.fov);
    prologue?.setFinaleScale(finaleView.nameScale);
   }
   desiredCamera.set(finaleView.eyeX,finaleView.eyeY,finaleView.eyeZ);
   lookTarget.set(finaleView.aimX,finaleView.aimY,FINALE_ANCHOR.z);
   // Once the journal is up, a window resize must reframe the shot on the
   // same frame as the journal changes size.
   const settled=finaleTime>=journalAt;
   camera.position.lerp(desiredCamera,settled?1:1-Math.exp(-dt*.6));
   smoothLook.lerp(lookTarget,settled?1:1-Math.exp(-dt*.7));
   for (const [index, at] of BEACON_RELAY_TIMES.entries()) {
    if (previous >= at || finaleTime < at) continue;
    const source = world?.pulseBeaconWitness(BEACON_STORIES[index].id) ?? PLACES[3];
    camera.updateWorldMatrix(true,false);
    const right = camera.matrixWorld.elements;
    const echo = landmarkEcho('wayfinder',camera.position,source,{x:right[0],z:right[2]});
    audio.playLandmark(echo,index);
    options.onBeaconRelay?.(index+1);
   }
   if(previous<BEACON_BROADCAST_TIME&&finaleTime>=BEACON_BROADCAST_TIME){
    returnLit=true;
    world?.sendReturnSignal();
   }
   if(previous<journalAt&&settled)options.onFinale();
  }
  if (mode === 'explore') {
    const visibility = cameraAvatarVisibility(camera.position.distanceTo(lookTarget));
    avatarVisibility = visibility < avatarVisibility ? visibility : THREE.MathUtils.damp(avatarVisibility,visibility,8,dt);
    if (avatarVisibility > .999) avatarVisibility = 1;
  } else {
    avatarVisibility = 1;
  }
  for(const [material,original] of avatarMaterials){material.opacity=original.opacity*avatarVisibility;material.depthWrite=avatarVisibility===1&&original.depthWrite;}
  if(debugFrame){canvas.dataset.cameraFov=camera.fov.toFixed(2);canvas.dataset.cameraDistance=camera.position.distanceTo(lookTarget).toFixed(3);canvas.dataset.avatarVisibility=avatarVisibility.toFixed(3);}
  if(!mobile){
   // Separate the shaded foreground from the warm middle distance, then
   // let the far ridges recede into blue air above the canopy.
   const daylight=mode==='explore'?camBlend:0;
   const altitude=flight?.height??0;
   // The lookout stays clear as the rider dismounts. Only the air above
   // the terrace thickens again to separate the furthest rows of islands.
   const highAir=THREE.MathUtils.smootherstep(player.position.y,FLIGHT.cruise,LOOKOUT.y);
   skyMat.uniforms.uCanopyFlight.value=mode==='explore'?Math.max(altitude,highAir):0;
   const haze=.0028+.0007*THREE.MathUtils.smoothstep(player.position.y,LOOKOUT.y,FLIGHT.ceiling);
   const spray=mode==='explore'?THREE.MathUtils.smootherstep(-player.position.z,36,60)
    *THREE.MathUtils.smootherstep(player.position.y,41,53)*(1-THREE.MathUtils.smootherstep(-player.position.z,62,88)):0;
   skyMat.uniforms.uSpray.value=spray;
   mist.color.lerpColors(basinHaze,sunlitHaze,altitude*.22+.23*spray+.21*highAir);
   mist.density=THREE.MathUtils.lerp(.00465+.0004*daylight+.00175*altitude,haze,highAir)+.018*spray;
   // Share the dome's twilight with the rider, wildlife and stone.
   // Cloud light replaces forest bounce once the camera clears the spray.
   const dusk=skyMat.uniforms.uCanopyFlight.value*THREE.MathUtils.smoothstep(camera.position.y,54,68);
   skyMat.uniforms.uSummit.value=dusk;
   hemi.color.lerpColors(noonSky,duskSky,dusk);
   hemi.groundColor.lerpColors(noonGround,cloudBounce,dusk);
   fill.color.lerpColors(noonFill,auroraFill,dusk);
   sun.intensity=5.18+daylight*.92-3.75*dusk;
   hemi.intensity=1.86-daylight*.27+.25*dusk;
   grade.strength=1-daylight*.12;
  }
  if(mode==='explore'||mode==='finale')camera.lookAt(smoothLook);
  if(flight)camera.rotateZ(flight.bank*.14);
  const previousPreviewTime=introPreview?.time;
  if(introPreview)introPreview.tick(realDt);
  else if(mode!=='explore')prologue?.update(dt,elapsed);
  const presentationTime=introPreview?.time??elapsed;
  const presentationStep=previousPreviewTime===undefined?dt:clamp(presentationTime-previousPreviewTime,0,.05);
  const flightProgress=openingSky.value.y;
  if(!previewing&&mode==='prologue'&&flightProgress>.52){
   camera.updateWorldMatrix(true,false);
   const right=camera.matrixWorld.elements;
   // Start with the descending camera, then ease to the player's ears before
   // movement takes over the listener and its position in the clearing.
   const listenerBlend=THREE.MathUtils.smoothstep(flightProgress,.70,.99);
   audio.followAir(flightProgress,THREE.MathUtils.lerp(camera.position.x,player.position.x,listenerBlend),
    THREE.MathUtils.lerp(camera.position.z,player.position.z,listenerBlend),right[0],right[2]);
  }else if(!previewing&&mode==='prologue')audio.followAir(flightProgress);
  else if(mode==='explore'||mode==='finale'){
   camera.updateWorldMatrix(true,false);
   const right=camera.matrixWorld.elements;
   const listener=mode==='finale'||travelling?camera.position:player.position;
   if(!mobile)audio.followSummit(mode==='explore'?player.position.y:0,player.position.z);
   if(flight)audio.followAir(1-flight.height*(.43+.016*flight.speed),listener.x,listener.z,right[0],right[2]);
   else audio.followValley(listener.x,listener.z,right[0],right[2]);
  }
  // Cover both shoulders as the lens passes through the canopy.
  if(flight)world?.setCameraSightline(camera.position.distanceTo(smoothLook)*1.15,'travel');
  else if(mode==='explore'&&player.visible&&!travelling)world?.setExplorerSightline(camera,player.position,avatarVisibility);
  else if(!journey)world?.setExplorerSightline();
  (contact.material as THREE.MeshBasicMaterial).opacity = .65 * (1 - jumpHeight * .18) * (mode === 'prologue' ? worldReveal : 1);
  updateSurvey(dt);if(debugFrame)surveyDebug();
  if(!previewing&&elapsed>=firstSignalAt){
   firstSignalAt=Infinity;
   if(!found.size&&!firstSignalHeard){
    firstSignalHeard=true;
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
     world?.sendTrailReply(nextObjective(player.position,found));
    camera.updateWorldMatrix(true,false);
    const right=camera.matrixWorld.elements;
    audio.playLandmark(landmarkEcho('wayfinder',player.position,WAYFINDER_POSITION,{x:right[0],z:right[2]}));
    options.onSignal?.('wayfinder');
   }
  }
  skyMat.uniforms.uTime.value=presentationTime;dust.rotation.y=presentationTime*.004;
  if(scan.visible){
   scanAge+=dt;
   advanceSonarPulses(sonarPulses,dt);
   if(advanceSonarEcho(sonarEcho,dt)){
    audio.play('echo');
    options.onSecret(options.locale==='zh'?'你敲了三下。山谷回了第四下。':'Three pulses. The valley answers with a fourth.');
   }
   const u=scanMaterial.uniforms;
   let minZ=Infinity,maxZ=-Infinity;
   for(let i=0;i<SONAR_MAX_PULSES;i++){
    const pulse=sonarPulses[i];
    if(pulse){
     const radius=Math.min(pulse.age,SONAR_PULSE_LIFETIME)*SONAR_SPEED;
     pulseData[i].set(pulse.x,pulse.z,pulse.age,sonarCrestOpacity(pulse.age));
     minZ=Math.min(minZ,pulse.z-radius);maxZ=Math.max(maxZ,pulse.z+radius);
    }
    else pulseData[i].set(0,0,-1,0);
   }
   u.echoRadius.value=sonarEchoRadius(sonarEcho);u.echoOpacity.value=sonarEchoOpacity(sonarEcho);
   u.echoOffset.value.set(sonarEcho.centerX,sonarEcho.centerZ);
   if(u.echoOpacity.value>0){
    minZ=Math.min(minZ,sonarEcho.centerZ-u.echoRadius.value);
    maxZ=Math.max(maxZ,sonarEcho.centerZ+u.echoRadius.value);
   }
   // PlaneGeometry index rows run from negative to positive world Z. At 14m
   // beyond a crest its exponential tail is below one 16-bit alpha step.
   const row0=Math.max(0,Math.floor((minZ-14)/metresPerRow+scanRows/2));
   const row1=Math.min(scanRows,Math.ceil((maxZ+14)/metresPerRow+scanRows/2));
   if(row1>row0)scanGeo.setDrawRange(row0*indicesPerRow,(row1-row0)*indicesPerRow);
   else scanGeo.setDrawRange(0,0);
   scan.visible=sonarPulses.length>0||sonarEcho.pendingSeconds>=0||u.echoOpacity.value>0;
  }
  updateGear?.(found.size,scanAge);
  const temporalViewportHeight=grassCoverage&&temporalAvailable&&wantsTemporal()?Math.floor(visibleSize.y*sceneRatio(renderer.getPixelRatio())):0;
  if(overlook){
   overlook.group.visible=mode==='explore';
   const {clouds}=overlook;
   clouds.visible=player.position.y>42;
   clouds.material.uniforms.air.value=THREE.MathUtils.smoothstep(player.position.y,42,68)*(1-.96*skyMat.uniforms.uSpray.value);
   clouds.material.uniforms.time.value=presentationTime;
  }
  const replyArrival=world?.update(presentationTime,presentationStep,found,camera.position,(mode==='explore'||mode==='prologue')?player.position:undefined,returnLit,temporalViewportHeight);
  if(replyArrival&&mode==='explore'&&!found.has(replyArrival.id)){
   camera.updateWorldMatrix(true,false);
   const right=camera.matrixWorld.elements;
   audio.playLandmark(landmarkEcho('trail-receiver',player.position,replyArrival,{x:right[0],z:right[2]}));
  }
  if(debugFrame)canvas.dataset.sonar=JSON.stringify({sentAt:lastScan,age:scanAge,visible:scan.visible,activePulses:sonarPulses.filter(p=>p.age<SONAR_PULSE_LIFETIME).map(p=>({x:p.x,z:p.z,radius:p.age*SONAR_SPEED,opacity:sonarCrestOpacity(p.age)})),surfaceMemories:sonarPulses.length,echoOpacity:scanMaterial.uniforms.echoOpacity.value,echoRadius:scanMaterial.uniforms.echoRadius.value});
  {
   if(!profileStage)frameProfiler?.beforeRender();
   const shadowStart=transitionProfile?performance.now():0;
   // The same static valley remains on screen when the camera rises in the
   // finale. The explorer, animals and moving beacon parts still cast live.
   const valleyVisible=mode==='explore'||(mode==='prologue'&&worldReveal>0);
   // The moving shadows need full cadence at shoulder distance. Farther
   // out, keep the last depth map within a short wall-clock age limit.
   const revealTravel=openingSky.value.y;
   const canopyFlight=autoArrival()&&useShadowCache&&ready&&worldReveal>0
    &&revealTravel>=.74&&revealTravel<.92;
   const wideCanopy=revealTravel<.855;
   arrivalShadowAge+=realDt;
   const shadowIsFresh=fixedArrivalShadowCadence
    ? arrivalShadowHolds===0&&(revealTravel<.825||realDt<=1/30)
    : arrivalShadowHolds<(wideCanopy?2:1)&&arrivalShadowAge<=(wideCanopy?.052:.044);
   const reuseShadow=canopyFlight&&previousCanopyShadow&&shadowIsFresh&&sun.shadow.map!==null
    &&!renderer.shadowMap.needsUpdate&&!sun.shadow.needsUpdate;
   previousCanopyShadow=canopyFlight;
   if(reuseShadow)arrivalShadowHolds++;
   else{arrivalShadowAge=0;arrivalShadowHolds=0;}
   // Keep the cached dirty bounds at the last depth draw when reusing it.
   if(!reuseShadow)shadowCache.prepare(camera,useShadowCache&&ready&&!ridgeHandoff.coversWorld()&&(valleyVisible||mode==='finale'));
   const renderStart=transitionProfile?performance.now():0;
   renderer.info.reset();
   warmApproach();
   if(desktopAuto()&&mode==='prologue'){
    // The valley's bridge light and waterfalls are lit in the scene. End
    // the remaining star bloom as the canopy fills the view.
    const glow=1-THREE.MathUtils.smoothstep(worldReveal,.10,legacyArrivalBloom?.55:ARRIVAL_BLOOM_DAYLIGHT_END);
    bloom.strength=.22*glow;
    bloom.enabled=glow>0;
   }else bloom.strength=.22;
   if(bloomOutput.enabled)bloomOutput.setBloomTexture(bloom.enabled?bloom.getBloomTexture():null);
   if(temporalAvailable&&historyActive!==wantsTemporal())applyResolution(qualityState.ratio);
   if(renderer.getPixelRatio()!==presentationRatio(qualityState.ratio)){
    resizeBuffers(visibleSize.x,visibleSize.y,qualityState.ratio);
   }
   updateScenePixelRatio();
   const prepareRidgeHalo=fastArrivalHalo&&reconstructArrival()&&bloom.enabled;
   bloom.setArrivalHalo(prepareRidgeHalo&&worldReveal>0);
   if(prepareRidgeHalo&&worldReveal===0)bloom.prepareArrivalHalo(renderer);
   if(autoArrival()&&bloomOutput.enabled&&useDeferredRidge&&transitionProgress>.44&&worldReveal<RIDGE_HANDOFF_REVEAL_END) {
    // Reserve the sky buffer at the first ridge frame's actual resolution.
    const scale=Math.min(qualityState.ratio,AUTO_RIDGE_SCENE_SCALE);
    ridgeHandoff.prepareHistoryOverlay(renderer,
     Math.floor(visibleSize.x*scale),Math.floor(visibleSize.y*scale));
   }
   if(useSingleSampleSky&&usesHighQuality(qualityMode))updateOpeningCoverage();
   if(singleSampleSky&&transitionPhase==='transit'&&transitionProgress>.48&&skyHandoffTarget!==composer.writeBuffer){
    // The next opaque pass already owns this target. Allocate it before the
    // ridge becomes visible so its first draw only switches sample coverage.
    skyHandoffTarget=composer.writeBuffer;
    renderer.initRenderTarget(skyHandoffTarget);
   }
   if(historyActive){
    const exploring=mode==='explore';
    const stationary=exploring?!moving&&grounded&&!journey:mode==='finale'&&finaleTime>=journalAt;
    temporal.render(camera,composer.readBuffer,composer.writeBuffer,bloomOutput,drawComposer,
     realDt<.08&&(exploring||worldReveal>0),stationary);
   }else if(reuseShadow){
    const shadow=renderer.shadowMap, auto=shadow.autoUpdate;
    shadow.autoUpdate=false;
    try{drawComposer();}
    finally{shadow.autoUpdate=auto;}
   }else drawComposer();
   // Keep the painted title through the first live submission. By the
   // second draw the compositor can replace it with the complete name.
   if(mode==='prologue'&&openingDraws<2&&prologue?.active()){
    openingDraws++;
    if(openingDraws===2)host.dataset.openingPresented='true';
   }
   // The upload queue can make ground inputs resident during star flight.
   // Use that window for mip copies before scene and sky both need the GPU.
   // If inputs arrive later, keep advancing after the visible terrain draw.
   const groundFlightWindow=autoArrival()&&flightProgress>.18&&flightProgress<.61;
   if (groundChannels === 'pending' && (valleyVisible||groundFlightWindow) && world && groundPacker) {
    groundChannels=world.prepareGroundChannels(renderer,groundPacker);
    if(groundChannels!=='pending'){groundPacker.dispose();groundPacker=undefined;}
   }
   if (debugFrame) canvas.dataset.groundChannels=groundChannels;
   const captureStart=transitionProfile?performance.now():0;
   audio.captureRecordingFrame();
   if(transitionProfile){transitionProfile.record({intervalMs:realDt*1000,updateMs:shadowStart-traceStart,shadowMs:renderStart-shadowStart,renderMs:captureStart-renderStart,captureMs:performance.now()-captureStart,mode,phase:transitionPhase,progress:transitionProgress,reveal:worldReveal,recording:audio.isRecording()});if(debugFrame)host.dataset.transitionProfile=JSON.stringify(transitionProfile.snapshot());}
   if(!profileStage)frameProfiler?.afterRender();
   if(debugFrame)canvas.dataset.profileStage=frameProfiler?(profileStage??'frame'):'off';
   if(debugFrame){canvas.dataset.pipeline='composer';canvas.dataset.postprocess=JSON.stringify({...scenePass.snapshot(),bloom:bloom.snapshot(),combinedOutput:bloomOutput.enabled,legacyMsaa,diagnosticNoMsaa,skyOrder:sky.renderOrder,postSamples:composer.readBuffer.samples,temporal:{available:temporalAvailable,active:historyActive,...temporal.snapshot()}});canvas.dataset.shadowCache=JSON.stringify({...shadowCache.snapshot(),shadowEnabled:renderer.shadowMap.enabled,shadowAuto:renderer.shadowMap.autoUpdate,cameraLayers:camera.layers.mask,sunVisible:sun.visible,sunCaster:sun.castShadow});}
  }
  // Quality reacts to wall-clock rendering cost, not the clamped physics
  // step; otherwise a 10fps device takes twice as long to shed GPU work.
  qualityElapsed+=Math.min(realDt,1);
  if(qualityMode==='auto'&&qualityElapsed>=1){const next=sampleQuality(qualityState,fps,qualityElapsed,Math.min(devicePixelRatio,maxDpr));qualityElapsed=0;const ratioChanged=next.ratio!==qualityState.ratio,particlesChanged=next.particleScale!==qualityState.particleScale;qualityState=next;if(ratioChanged)applyResolution(next.ratio);else if(particlesChanged)prologue?.setParticleBudget(next.particleScale,qualityMode);}
  frameTick+=dt;if(frameTick>.1){frameTick=0;notifyFrame(moving);}
  if(debugFrame){canvas.dataset.uiUpdates=String(uiUpdates);canvas.dataset.journey=journeyDestination??'';canvas.dataset.journeyProgress=journey?(journey.elapsed/journey.duration).toFixed(3):'1';}
  if(debugFrame)canvas.dataset.input=JSON.stringify({keys:[...keys].filter(code=>movementCodes.has(code)),stick,sprint,pointer:activePointer,yaw,pitch,events:inputEvents});
  if(debugFrame){canvas.dataset.position=player.position.toArray().map(n=>n.toFixed(3)).join(',');canvas.dataset.animation=currentAction;canvas.dataset.fps=String(fps);canvas.dataset.found=[...found].join(',');canvas.dataset.mode=mode;canvas.dataset.triangles=String(renderer.info.render.triangles);canvas.dataset.calls=String(renderer.info.render.calls);canvas.dataset.quality=qualityMode;canvas.dataset.ratio=String(renderer.getPixelRatio());canvas.dataset.audio=audio.state();}
  if(debugFrame)Object.assign(window,{__adventure:{mode,ready,position:player.position.toArray(),heading:yaw,animation:currentAction,found:[...found],nearest,distance:nearestDistance,fps,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,controls:api}});
 }
 const api:AdventureControls={setDiscoveries(ids,finaleSeen,firstReplyReceived){
  found.clear();
  for(const station of PLACES)if(station.id!=='beacon'&&ids.includes(station.id))found.add(station.id);
  if(overlook&&!flight)overlook.aim(nextObjective(LOOKOUT,found));
  if(firstReplyReceived!==undefined){
   firstSignalHeard=firstReplyReceived;
   if(firstSignalHeard)firstSignalAt=Infinity;
  }
  if(found.size<3){returnLit=false;world?.clearReturnSignal();}
  else if(mode!=='finale'&&finaleSeen!==undefined)returnLit=finaleSeen;
 },toggleFlight,inspectStation,previewInstrument:input=>inspection?.preview(input),rotateInspection:radians=>inspection?.rotate(radians),primeAudio:()=>{void audio.unlock();},atlasTick:source=>{void audio.uiTick(source);},startPrologue,skipPrologue:()=>prologue?.skip(),start,showTitle,restart,setQuality,testContextLoss:()=>{if(debug)renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext();},startDebugRecording:()=>debug&&ready&&mode==='prologue'?audio.startRecording():Promise.resolve(false),stopDebugRecording:()=>audio.stopRecording(),isDebugRecording:()=>audio.isRecording(),move:(x,y)=>{if(journey)return;stick.x=clamp(x,-1,1);stick.y=clamp(y,-1,1);},look,setRunning:v=>{if(!journey)sprint=v;},jump,scan:()=>{if(!journey)pulse();},interact,travel,setPaused:v=>{if(paused===v){syncWorldAudio();return;}perf.resetWarmup();frameProfiler?.reset();paused=v;clearInput();syncWorldAudio();},setMuted:v=>audio.setMuted(v),resetCamera:()=>{if(!journey&&!flight){yaw=0;pitch=WALK_CAMERA.pitch;zoom=WALK_CAMERA.distance;}},finish,dispose:()=>{
  introPreview?.dispose();
  cancelJourney();if(disposed)return;disposed=true;preparationAbort.abort();textureUploads?.dispose();loadDiagnostics?.mark('disposed');loadDiagnostics?.close();loadingManager.abort();loadWatchdog.close();cancelAnimationFrame(raf);resize.disconnect();clearInput();window.removeEventListener('keydown',onKey);window.removeEventListener('keyup',onKey);window.removeEventListener('blur',clearInput);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',saveGround);canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',movePointer);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('pointerenter',enterPointer);canvas.removeEventListener('pointerleave',leavePointer);canvas.removeEventListener('lostpointercapture',lostPointer);canvas.removeEventListener('wheel',wheel);canvas.removeEventListener('webglcontextlost',contextLost);mixer?.stopAllAction();if(model)mixer?.uncacheRoot(model);audio.dispose();canvas.remove();
  delete host.dataset.openingPresented;
  const releaseGraphics=()=>{groundPacker?.dispose();shadowCache.dispose();frameProfiler?.dispose();prologue?.dispose();world?.dispose();disposeObject(scene);studioEnvironment?.dispose();landscapeEnvironment?.dispose();fxaa.dispose();impactPass.dispose();ridgeHandoff.dispose();scenePass.dispose();bloomOutput.setBloomTexture(null);bloomOutput.dispose();outputPass.dispose();bloom.dispose();composer.dispose();renderer.dispose();};
  // Let the cancellable compiler/frame scheduler settle before releasing
  // GPU resources; no readiness polling remains after abort.
  if(preparationPromise)void preparationPromise.then(releaseGraphics,releaseGraphics);else releaseGraphics();
  if('__adventure' in window)delete (window as unknown as Record<string,unknown>).__adventure;
 }};
 ensurePrologue().previewLoading();prologue!.setLoading(lastLoad);revealWorld(0);bloom.enabled=qualityMode!=='low';
 const scheduleFirstFrame=()=>{if(!disposed&&!fatal)raf=requestAnimationFrame(tick);};
 const field=scene.getObjectByName('ExpeditionParticleField');
 let titleProgram:Promise<void>|undefined;
 if(field&&renderer.extensions.has('KHR_parallel_shader_compile')){
  // Match the composer's linear output without allocating or drawing a full-size buffer.
  const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
  const previous=renderer.getRenderTarget();
  try{
   renderer.setRenderTarget(target);
   titleProgram=compileScene({renderer,scene:field,targetScene:scene,camera,signal:preparationAbort.signal,timeoutMs:100});
  }catch{ /* The normal render path also supports drivers that cannot precompile this draw. */ }
  finally{renderer.setRenderTarget(previous);target.dispose();}
 }
 if(titleProgram)void titleProgram.then(scheduleFirstFrame,scheduleFirstFrame);
 else scheduleFirstFrame();
 return api;
}
function disposeObject(root:THREE.Object3D){const materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>(),geometries=new Set<THREE.BufferGeometry>();root.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Points){geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);}}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}
function emptyControls():AdventureControls{const noop=()=>{};return {toggleFlight:noop,setDiscoveries:noop,inspectStation:noop,previewInstrument:noop,rotateInspection:noop,startPrologue:noop,skipPrologue:noop,primeAudio:noop,atlasTick:noop,start:noop,showTitle:noop,restart:noop,setQuality:noop,testContextLoss:noop,startDebugRecording:async()=>false,stopDebugRecording:async()=>null,isDebugRecording:()=>false,move:noop,look:noop,setRunning:noop,jump:noop,scan:noop,interact:noop,travel:noop,setPaused:noop,setMuted:noop,resetCamera:noop,finish:noop,dispose:noop};}
