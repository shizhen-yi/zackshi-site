import {createDebugRecording, type DebugRecordingHandle} from './debug-recording';
import {prepareEntryAudioOutput} from './entry-audio-output';
import {createGrainContact} from './grain-contact';
import type {LandmarkEcho} from './landmark-sound';
import {createOpeningAir} from './opening-air';
import {createIntroAudio, INTRO_FLIGHT_AMBIENCE, INTRO_MASTER_GAIN as MASTER_LEVEL, revealRecordedAmbience} from './intro-audio';
import {RELEASE_TIMING, type IntroCue} from './intro-timeline';
import {loadedIntroRecordings, preloadIntroRecordings} from './intro-recordings';
import type {PrologueCue} from './prologue';
import {createRainforestAudio, rainforestArrival, rainforestWaterArrival} from './rainforest-audio';
import {recordedSound} from './sound-assets';
import {FOOTSTEP_TRIM, INTRO_WORLD_CONTACTS, scheduleRecordedCue, type CueMix} from './sound-clips';
import {SPAWN} from './terrain';

type ClipRecording = 'cues' | 'spring';
type Cue = `prologue-${PrologueCue}` | 'button' | 'scan' | 'echo' | 'reveal' | 'enter' | 'wing' | 'alight';
type Voice = {source: AudioBufferSourceNode; gain: GainNode; opening: boolean};
type EntryAudio = () => Promise<AudioContext | null> | null;

const stoneSteps = ['stone1', 'stone2', 'stone3', 'stone4', 'stone5', 'stone6'] as const;
const earthSteps = ['earth1', 'earth2', 'earth3', 'earth4', 'earth5', 'earth6'] as const;
const springSteps = ['spring1', 'spring2', 'spring3', 'spring4'] as const;
const relayMix: readonly (readonly CueMix[])[] = [
  [{clip:'bell',level:.31,rate:.84}],
  [{clip:'bell',level:.30,rate:1.0},{clip:'bowl',level:.085,rate:1.29,delay:.095}],
  [{clip:'bell',level:.28,rate:1.26},{clip:'bowl',level:.24,rate:.78,delay:.105}],
];

const eventMix: Partial<Record<Cue, readonly CueMix[]>> = {
  'prologue-wake': [{clip: 'bell', level: .19, rate: 1.05}],
  'prologue-charged': [{clip: 'latch', level: .17}, {clip: 'bell', level: .085, rate: 1.32, delay: .065}],
  'prologue-short-burst': [{clip: 'latch', level: .13, rate: .83}],
  'prologue-release': [
    {clip: 'rush', level: .55, pan: -.14, rate: .93},
    {clip: 'rock', level: .26, rate: .58, delay: .065},
    {clip: 'night', level: .20, delay: .60},
  ],
  'prologue-ridge': [{clip: 'ridge', level: .34, rate: .70, pan: .16}],
  'prologue-arch': INTRO_WORLD_CONTACTS.arch,
  'prologue-land': INTRO_WORLD_CONTACTS.land,
  enter: [{clip: 'earth2', level: .14, rate: .94}],
  wing: [{clip:'rush',level:.16,rate:1.21,trimStart:.22,duration:1.21}],
  alight: [
    {clip:'rock',level:.22,rate:.84,trimStart:.16},
    {clip:'earth2',level:.145,rate:.94,delay:.065,trimStart:FOOTSTEP_TRIM.earth2},
  ],
  button: [{clip: 'latch', level: .10, rate: .97}],
  scan: [{clip: 'bell', level: .14, rate: 1.04, duration: .60}],
  echo: [{clip: 'bowl', level: .13, rate: .68}],
  reveal: [{clip: 'bell', level: .15, rate: 1.03}],
};

const landmarkMix: Record<LandmarkEcho['id'], readonly CueMix[]> = {
  painbomber: [{clip: 'bowl', level: .43, rate: .76}],
  zhiji: [{clip: 'bell', level: .35, rate: 1.00}],
  virtualpad: [{clip: 'bell', level: .31, rate: 1.24}],
  wayfinder: [
    {clip: 'latch', level: .19, rate: .91},
    {clip: 'bowl', level: .26, rate: .83, duration: 1.28, delay: .08},
  ],
  'trail-receiver': [{clip: 'bell', level: .22, rate: .92}],
};

export function createAdventureAudio(canvas: HTMLCanvasElement, takeEntryAudio?: EntryAudio, visiblePixels?:()=>{width:number;height:number}) {
  let context: AudioContext | undefined;
  let uiContext: AudioContext | undefined;
  let lastTickOutput: AudioContext | undefined;
  let connecting: Promise<void> | undefined;
  let master: GainNode | undefined;
  let wind: AudioBufferSourceNode | undefined;
  let air: ReturnType<typeof createOpeningAir> | undefined;
  let rainforest: ReturnType<typeof createRainforestAudio> | undefined;
  let grain: ReturnType<typeof createGrainContact> | undefined;
  const samples: Partial<Record<ClipRecording, AudioBuffer>> = {};
  const loading: Partial<Record<ClipRecording, Promise<AudioBuffer | undefined>>> = {};
  let recordingDestination: MediaStreamAudioDestinationNode | undefined;
  let recording: DebugRecordingHandle | undefined;
  let intro: ReturnType<typeof createIntroAudio> | undefined;
  let introActive = false, introStartPending = false;
  let introReleased=false, introFull=false, introSettled=false, introFlight=false, introArriving=false;
  let score: Voice | undefined;
  let summitBuffer: AudioBuffer | undefined;
  let preparingScore = false, aboveFalls = false, retryAfter = 0;
  let ambienceBus: GainNode | undefined;
  let muted = false, disposed = false, paused = false, startOnResume = false;
  let airProgress = 0, inValley = false, generation = 0, lastTick = -Infinity, ticks = 0;
  let stoneIndex = 0, earthIndex = 0, springIndex = 0;
  let springRequested = false;
  let waterRequested = false;
  const listener = {x: SPAWN.x, z: SPAWN.z, rightX: 1, rightZ: 0};
  const voices = new Set<Voice>();
  try { muted = localStorage.getItem('zackshi.muted') === '1'; } catch {}

  function loadClips(output: AudioContext, recording: ClipRecording = 'cues') {
    const buffer = samples[recording];
    if (buffer) return Promise.resolve(buffer);
    loading[recording] ??= recordedSound(recording).then(bytes => output.decodeAudioData(bytes.slice(0)))
      .then(buffer => disposed ? undefined : (samples[recording] = buffer))
      .catch(() => undefined)
      .finally(() => { delete loading[recording]; });
    return loading[recording];
  }

  function stopScore() {
    if (score) {
      score.source.stop();
      score.gain.disconnect();
      score = undefined;
    }
    aboveFalls = false;
    summitBuffer = undefined;
  }

  // The spray clears around z=-88. Give the horn four seconds to open
  // up on the guided ascent, with a wider exit boundary for banking turns.
  function followSummit(y: number, z: number) {
    const output = context;
    if (!output || !master || !ambienceBus || paused || disposed || output.state !== 'running') return;
    const now = output.currentTime;
    const approaching = y > 29 && z < -28;
    if (approaching && !muted && !summitBuffer && !preparingScore && now >= retryAfter) {
      preparingScore = true;
      void recordedSound('summit').then(bytes => output.decodeAudioData(bytes.slice(0)))
        .then(buffer => { if (!disposed && !introActive) summitBuffer = buffer; })
        .catch(() => { retryAfter = output.currentTime + 30; })
        .finally(() => { preparingScore = false; });
    }
    const audible = aboveFalls ? y > 39 && z < -42 : y > 48 && z < -61;
    if (audible && !aboveFalls && summitBuffer && !muted) {
      if (!score) {
        const source = output.createBufferSource(), gain = output.createGain();
        source.buffer = summitBuffer;
        source.loop = true;
        gain.gain.value = 0;
        source.connect(gain).connect(master);
        source.start();
        score = {source, gain, opening:false};
      }
      aboveFalls = true;
      score.gain.gain.setTargetAtTime(.72, now, .48);
      ambienceBus.gain.setTargetAtTime(.54, now, .65);
    } else if (!audible && aboveFalls && score) {
      aboveFalls = false;
      score.gain.gain.setTargetAtTime(0, now, .68);
      ambienceBus.gain.setTargetAtTime(1, now, .82);
    }
    if (!aboveFalls && score && score.gain.gain.value < .001) stopScore();
    if (!approaching && !score) summitBuffer = undefined;
  }

  function updateAir() {
    if (paused || disposed || context?.state !== 'running' || !ambienceBus) return;
    const {x, z, rightX, rightZ} = listener;
    if (inValley && !muted && !springRequested) {
      springRequested = true;
      void loadClips(context,'spring');
    }
    if (!muted && (inValley || airProgress > (introReleased ? .23 : .52)) && !rainforest) {
      const output = context;
      const ambience = rainforest = createRainforestAudio(output, ambienceBus);
      // A failed ambience download leaves the existing air audible. Neither
      // recording is required for entry, and one can play without the other.
      loadAmbience(output, 'forest', ambience.addForest);
      loadAmbience(output, 'falls', ambience.addFalls);
    }
    if (!muted && (inValley || airProgress > .61) && rainforest && !waterRequested) {
      waterRequested = true;
      loadAmbience(context, 'pool', rainforest.addWater);
    }
    const forestPresence = inValley ? 1 : rainforestArrival(airProgress);
    const waterPresence = inValley ? 1 : rainforestWaterArrival(airProgress);
    rainforest?.follow(x, z, rightX, rightZ, forestPresence, waterPresence);
    if (inValley) air?.followValley(x, z, rightX, rightZ, rainforest?.hasForest());
    else air?.follow(airProgress, rainforest?.hasForest() ? forestPresence : 0, context.currentTime, listener);
  }

  function loadAmbience(output: AudioContext, name: 'forest' | 'falls' | 'pool', add: (buffer: AudioBuffer) => void) {
    const decode = (key: Parameters<typeof recordedSound>[0]) =>
      recordedSound(key).then(bytes => output.decodeAudioData(bytes.slice(0)));
    // Web Audio support for Ogg/Opus varies. Keep the original seamless
    // loops available for decoders that reject the smaller files.
    const loop = name === 'forest' ? decode(name) : decode(`${name}Opus`).catch(() => {
      if (!disposed) return decode(name);
    });
    void loop.then(buffer => {
      if (buffer && !disposed) add(buffer);
    }).catch(() => {});
  }

  function connect(prepared: AudioContext | null) {
    if (disposed) {
      void prepared?.close().catch(() => {});
      return;
    }
    const output = context = prepared ?? new AudioContext();
    if (paused && output.state === 'running') void output.suspend().catch(() => {});
    const bus = master = output.createGain();
    bus.gain.value = muted ? 0 : MASTER_LEVEL;
    bus.connect(output.destination);
    const landscape=ambienceBus=output.createGain();
    landscape.gain.value=!introActive||introArriving ? 1 : introReleased ? INTRO_FLIGHT_AMBIENCE : 0;
    landscape.connect(bus);
    void loadClips(output);
    void recordedSound('wind').then(bytes => output.decodeAudioData(bytes.slice(0))).then(buffer => {
      if (disposed) return;
      wind = output.createBufferSource();
      wind.buffer = buffer;
      wind.loop = true;
      air = createOpeningAir(output, wind, landscape, airProgress);
      wind.start();
      updateAir();
    }).catch(() => {});
  }

  async function unlock() {
    if (disposed || paused || muted) return;
    try {
      if (!context) {
        if (!connecting) {
          const prepared = takeEntryAudio?.() ?? prepareEntryAudioOutput();
          if (prepared) connecting = prepared.then(connect).finally(() => { connecting = undefined; });
          else connect(null);
        }
        if (connecting) await connecting;
      }
      if (context?.state === 'suspended' && !paused && !disposed) await context.resume();
      activateIntro();
      updateAir();
    } catch { /* The route remains available when audio cannot start. */ }
  }

  function schedule(output: AudioContext, destination: AudioNode, buffer: AudioBuffer,
    mix: CueMix, opening: boolean, moment: number) {
    if(voices.size>=18)return false;
    let voice:Voice;
    const cue=scheduleRecordedCue(output,destination,buffer,mix,moment,()=>voices.delete(voice));
    if(cue){voice={...cue,opening};voices.add(voice);}
    return !!cue;
  }

  function playMix(parts: readonly CueMix[], opening = false, recording: ClipRecording = 'cues') {
    const output = context, destination = master;
    if (muted || paused || disposed || output?.state !== 'running' || !destination) return;
    const moment = output.currentTime;
    const session = generation;
    const emit = (buffer: AudioBuffer) => {
      if (session !== generation || disposed || paused || muted ||
          output.state !== 'running' || output.currentTime - moment > .40) return;
      for (const part of parts) schedule(output, destination, buffer, part, opening, moment);
    };
    const buffer = samples[recording];
    if (buffer) emit(buffer);
    else void loadClips(output,recording).then(buffer => { if (buffer) emit(buffer); });
  }

  function cancelOpening() {
    generation++;
    grain?.release();
    if (!context) return;
    const now = context.currentTime;
    for (const voice of voices) {
      if (!voice.opening) continue;
      const gain = voice.gain.gain;
      if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(now);
      else gain.cancelScheduledValues(now);
      gain.setTargetAtTime(0, now, .010);
      voice.source.stop(now + .05);
    }
  }

  function play(cue: Cue) {
    if (cue === 'prologue-cancel') {
      cancelOpening();
      return;
    }
    if (cue === 'prologue-release') grain?.release();
    const parts = eventMix[cue];
    if (parts) playMix(parts, cue.startsWith('prologue-'));
  }

  function followGrains(heldSeconds: number, x: number, drag: number) {
    if (muted || paused || disposed || !master || context?.state !== 'running' || heldSeconds < .12) return;
    grain ??= createGrainContact(context, master);
    grain.follow(heldSeconds, x, drag);
  }

  function activateIntro() {
    const output = context;
    if (!introActive || introArriving || muted || paused || disposed || !master || output?.state !== 'running') return;
    if(!intro) {
      void preloadIntroRecordings();
      intro=createIntroAudio(output,master,loadedIntroRecordings(),()=>samples.cues);
    }
    if (introStartPending) {
      introStartPending=false;
      intro.start();
    } else if(intro.resume()){
      if(introSettled)intro.cue({kind:'word-chord'});
      if(introFlight)intro.cue({kind:'ribbon-flight'});
    }
  }

  function introCue(event: IntroCue) {
    if (event.kind==='enter') {
      stopScore();
      introActive=true;
      introStartPending=!muted;
      introReleased=introFull=introSettled=introFlight=introArriving=false;
      if (context && ambienceBus) {
        ambienceBus.gain.cancelScheduledValues(context.currentTime);
        ambienceBus.gain.setTargetAtTime(0,context.currentTime,.028);
      }
      activateIntro();
      if (introStartPending) void unlock();
      return;
    }
    if (event.kind==='charge-cancel') introFull=false;
    if(event.kind==='word-chord')introSettled=true;
    if(event.kind==='ribbon-flight')introFlight=true;
    if (event.kind==='release') {
      introReleased=true;
      if (context && ambienceBus)
        ambienceBus.gain.setTargetAtTime(INTRO_FLIGHT_AMBIENCE,context.currentTime+RELEASE_TIMING.normalSpeed,.24);
    }
    if(event.kind==='rainforest'){
      if(!introArriving&&context&&ambienceBus)revealRecordedAmbience(ambienceBus.gain,context.currentTime+.004);
      introArriving=true;
    }
    if (!introActive || muted || paused || disposed || context?.state!=='running') return;
    if (event.kind==='release-impact') {
      navigator.vibrate?.(80);
      return;
    }
    activateIntro();
    intro?.cue(event);
    if (event.kind==='warp-exit') navigator.vibrate?.(40);
    if (event.kind==='forge') navigator.vibrate?.(12);
  }

  function endIntro(landed:boolean) {
    if (disposed) return;
    introActive=introStartPending=false;
    if(landed&&introArriving)return;
    intro?.silence(.24);
    if (context && ambienceBus) {
      ambienceBus.gain.cancelScheduledValues(context.currentTime);
      ambienceBus.gain.setTargetAtTime(1,context.currentTime,.18);
    }
  }

  function playLandmark(echo: LandmarkEcho, relayIndex?: number) {
    if (inValley) {
      air?.makeRoom();
      rainforest?.makeRoom();
    }
    const parts = relayIndex === undefined ? landmarkMix[echo.id] : relayMix[relayIndex] ?? relayMix[1];
    playMix(parts.map(part => ({...part, level:part.level*echo.level, pan:echo.pan})));
  }

  async function uiTick(source?: 'entry') {
    const now = performance.now();
    if (disposed || muted || document.hidden || now - lastTick < 80) return;
    lastTick = now;
    try {
      let output: AudioContext | undefined;
      if (source === 'entry' && !paused) {
        await unlock();
        output = context;
      } else {
        output = uiContext ??= new AudioContext();
        if (output.state === 'suspended') await output.resume();
      }
      if (disposed || muted || document.hidden || output?.state !== 'running') return;
      const buffer = await loadClips(output);
      if (!buffer || disposed || muted || document.hidden || output.state !== 'running' || performance.now() - now > 450) return;
      lastTickOutput = output;
      const destination = output === context && master ? master : output.destination;
      if (schedule(output, destination, buffer, {clip: 'latch', level: .042, rate: 1.10}, false, output.currentTime)) ticks++;
    } catch { /* UI remains usable with a suspended audio device. */ }
  }

  function releaseRecordingBus() {
    if (!recordingDestination) return;
    try { master?.disconnect(recordingDestination); } catch {}
    recordingDestination = undefined;
  }

  function cancelRecording() {
    const active = recording;
    recording = undefined;
    active?.cancel();
    releaseRecordingBus();
  }

  return {
    state: () => context?.state ?? 'locked',
    canCueOpening: () => muted || (context?.state === 'running' && Boolean(samples.cues)),
    openingAudioPending: () => introStartPending && !muted && !paused,
    uiState: () => ({state: lastTickOutput?.state ?? 'locked', ticks}),
    followSummit, unlock, play, introCue, introFlyby:(pan:number)=>intro?.followFlyby(pan), endIntro, followGrains, playLandmark, uiTick, cancelRecording,
    introShimmer:(pan:number)=>intro?.followShimmer(pan),
    introFlight(progress:number,speed:number){
      if(introActive&&!introArriving&&!muted&&!paused)intro?.followFlight(progress,speed);
    },
    introCharge(charge: number, movement: number, pan: number) {
      if (!introActive || muted || paused || disposed || context?.state!=='running') return;
      activateIntro();
      intro?.followCharge(charge,undefined,movement,pan);
      if (charge>=1&&!introFull) {
        introFull=true;
        navigator.vibrate?.([20,40,20]);
      }
    },
    followAir(progress: number, x = SPAWN.x, z = SPAWN.z, rightX = 1, rightZ = 0) {
      airProgress = progress;
      inValley = false;
      listener.x = x;
      listener.z = z;
      listener.rightX = rightX;
      listener.rightZ = rightZ;
      updateAir();
    },
    followValley(x: number, z: number, rightX: number, rightZ: number) {
      listener.x = x;
      listener.z = z;
      listener.rightX = rightX;
      listener.rightZ = rightZ;
      inValley = true;
      updateAir();
    },
    step(stone: boolean, pan: number, running: boolean, wet = false) {
      if (wet && samples.spring) {
        const clip = springSteps[springIndex++ % springSteps.length];
        playMix([{clip, trimStart:FOOTSTEP_TRIM[clip], pan:pan*.50, level:running?.158:.112, rate:running?1.08:1}],false,'spring');
        return;
      }
      const clip = stone ? stoneSteps[stoneIndex++ % stoneSteps.length] : earthSteps[earthIndex++ % earthSteps.length];
      playMix([{clip, trimStart: FOOTSTEP_TRIM[clip], pan: pan * .26, level: running ? .20 : .126, rate: running ? 1.08 : 1}]);
    },
    async startRecording() {
      if (disposed || muted) return false;
      if (recording) return true;
      await unlock();
      if (!context || !master || context.state !== 'running' || typeof context.createMediaStreamDestination !== 'function') return false;
      recordingDestination = context.createMediaStreamDestination();
      master.connect(recordingDestination);
      try {
        recording = createDebugRecording(canvas, recordingDestination.stream, visiblePixels);
        return true;
      } catch {
        recordingDestination.stream.getTracks().forEach(track => track.stop());
        releaseRecordingBus();
        return false;
      }
    },
    async stopRecording() {
      const active = recording;
      if (!active) return null;
      recording = undefined;
      try { return await active.stop(); } finally { releaseRecordingBus(); }
    },
    captureRecordingFrame: () => recording?.captureFrame(),
    isRecording: () => Boolean(recording),
    setMuted(value: boolean) {
      muted = value;
      if (value) {
        introStartPending=false;
        intro?.silence(.08);
        if (introActive) navigator.vibrate?.(0);
        cancelOpening();
      }
      if (context && master) master.gain.setTargetAtTime(value ? 0 : MASTER_LEVEL, context.currentTime, .04);
      // A silent visit may have no mixer yet. Honor the menu choice on
      // resume without starting the wind while the world is paused.
      startOnResume = !value && paused;
      if (!value && !paused) void unlock();
    },
    pause(value: boolean) {
      paused = value;
      if (value) {
        generation++;
        grain?.release();
      }
      if (document.hidden) void uiContext?.suspend().catch(() => {});
      if (value) void context?.suspend().catch(() => {});
      else if (context || startOnResume) {
        startOnResume = false;
        void unlock();
      }
    },
    dispose() {
      cancelRecording();
      disposed = true;
      stopScore();
      intro?.dispose();
      grain?.dispose();
      air?.dispose();
      rainforest?.dispose();
      ambienceBus?.disconnect();
      try { wind?.stop(); } catch {}
      for (const voice of voices) {
        try { voice.source.stop(); } catch {}
      }
      voices.clear();
      void context?.close().catch(() => {});
      void uiContext?.close().catch(() => {});
    },
  };
}
