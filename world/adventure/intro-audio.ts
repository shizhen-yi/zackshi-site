import {INTRO_TIMING, INTRO_TRANSIT, RELEASE_TIMING, type IntroCue} from './intro-timeline';
import type {IntroRecording} from './intro-recordings';
import {scheduleRecordedCue} from './sound-clips';

const forgeNotes = [146.83,174.61,196.00,220.00,261.63,293.66,349.23];
const harmonics = [1,2.76,5.40,8.93];
const chordNotes = [146.83,220,349.23];
export const INTRO_MASTER_GAIN=.54;
export const INTRO_FLIGHT_AMBIENCE=.28;

export function revealRecordedAmbience(gain:AudioParam,at:number) {
  gain.cancelScheduledValues(at);
  gain.setValueAtTime(INTRO_FLIGHT_AMBIENCE,at);
  gain.linearRampToValueAtTime(1,at+INTRO_TRANSIT.crossfadeSeconds);
}

export function createIntroAudio(context:BaseAudioContext,destination:AudioNode,
  recordings:ReadonlyMap<IntroRecording,AudioBuffer>=new Map(), getContacts?:()=>AudioBuffer|undefined) {
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = .008;
  compressor.release.value = .24;
  const sfx = context.createGain(), music = context.createGain(), ambience = context.createGain();
  const slowMotion = context.createBiquadFilter();
  slowMotion.type='lowpass';
  slowMotion.Q.value=.38;
  const openFilter=context.sampleRate*.47;
  slowMotion.frequency.value=openFilter;
  const bus = context.createGain();
  sfx.connect(slowMotion).connect(bus);
  for (const lane of [music,ambience]) lane.connect(bus);
  bus.connect(compressor).connect(destination);
  const live = new Set<AudioScheduledSourceNode>();
  const sustained = new Set<AudioScheduledSourceNode>();
  let white: AudioBuffer | undefined, pink: AudioBuffer | undefined;
  let shipPan: StereoPannerNode | undefined;
  let shimmerPan: StereoPannerNode | undefined;
  let currentAmbience: GainNode | undefined;
  let pad: {notes:OscillatorNode[];recording?:AudioBufferSourceNode;filter:BiquadFilterNode;volume:GainNode} | undefined;
  let flightAir: {filter:BiquadFilterNode;volume:GainNode;pan:StereoPannerNode} | undefined;
  let nextFlightSample=0;
  let fadingToForest=false;
  let charge: {voices: (OscillatorNode|AudioBufferSourceNode)[]; gain: GainNode; filter: BiquadFilterNode;
    gripPan: StereoPannerNode; gripAt: number; crackleAt: number; heartbeatAt: number; full: boolean} | undefined;
  let gripVent: GainNode | undefined;
  let reverb: ConvolverNode | undefined;
  let seed = 0x129afe1;

  function random() {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }

  function texture(soft: boolean) {
    const cached = soft ? pink : white;
    if (cached) return cached;
    const buffer = context.createBuffer(1,context.sampleRate*2,context.sampleRate);
    const data = buffer.getChannelData(0);
    let low = 0, mid = 0;
    for (let i=0;i<data.length;i++) {
      const value = random()*2-1;
      low = .98*low+.02*value;
      mid = .81*mid+.19*value;
      data[i] = soft ? .62*value+.6*mid+low : value;
    }
    if (soft) pink=buffer;
    else white=buffer;
    return buffer;
  }

  function play(source: AudioScheduledSourceNode, nodes: AudioNode[], when: number, until?: number) {
    let node: AudioNode = source;
    for (const next of nodes) {
      node.connect(next);
      node=next;
    }
    live.add(source);
    if(until===undefined)sustained.add(source);
    source.onended=()=>{
      live.delete(source);
      sustained.delete(source);
      source.disconnect();
      for (const intermediate of nodes.slice(0,-1)) intermediate.disconnect();
    };
    source.start(when);
    if (until!==undefined) source.stop(until);
  }

  function envelope(at: number, duration: number, level: number, attack: number) {
    const gain=context.createGain();
    gain.gain.setValueAtTime(.00002,at);
    gain.gain.linearRampToValueAtTime(level,at+attack);
    gain.gain.exponentialRampToValueAtTime(.00002,at+duration);
    return gain;
  }

  function sample(id:IntroRecording,at:number,destination:AudioNode,maximum:number,level=.65,rate=1){
    const data=recordings.get(id);
    if(!data)return;
    const voice=context.createBufferSource();
    voice.buffer=data;
    voice.playbackRate.value=rate;
    const duration=Math.min(maximum,data.duration/rate);
    const edge=Math.min(.017,duration*.24);
    const volume=context.createGain();
    volume.gain.setValueAtTime(0,at);
    volume.gain.linearRampToValueAtTime(level,at+edge);
    volume.gain.setValueAtTime(level,at+duration-edge);
    volume.gain.linearRampToValueAtTime(0,at+duration);
    play(voice,[volume,destination],at,at+duration);
    return voice;
  }

  function tone(at: number, frequency: number, endFrequency: number, duration: number, level: number,
    destination: AudioNode, attack=.008, type:OscillatorType='sine') {
    const source=context.createOscillator();
    source.type=type;
    source.frequency.setValueAtTime(frequency,at);
    if (endFrequency!==frequency) source.frequency.exponentialRampToValueAtTime(endFrequency,at+duration);
    play(source,[envelope(at,duration,level,attack),destination],at,at+duration+.006);
    return source;
  }

  function filteredNoise(at: number, duration: number, from: number, to: number, level: number,
    destination: AudioNode, type: BiquadFilterType='bandpass', attack=.013) {
    const source=context.createBufferSource();
    source.buffer=texture(false);
    const filter=context.createBiquadFilter();
    filter.type=type;
    filter.Q.value=.78;
    filter.frequency.setValueAtTime(from,at);
    filter.frequency.exponentialRampToValueAtTime(to,at+duration);
    play(source,[filter,envelope(at,duration,level,attack),destination],at,at+duration+.006);
  }

  function drone(at: number) {
    if (currentAmbience) return;
    const layer=currentAmbience=context.createGain();
    layer.gain.setValueAtTime(.00002,at);
    layer.gain.exponentialRampToValueAtTime(1,at+.20);
    layer.connect(ambience);
    const recording=recordings.get('s1');
    if(recording){
      const source=context.createBufferSource(), weight=context.createGain();
      source.buffer=recording;source.loop=true;weight.gain.value=.21;
      play(source,[weight,layer],at);
      source.addEventListener('ended',()=>layer.disconnect(),{once:true});
      return;
    }
    for (const hz of [55,55.3]) {
      const oscillator=context.createOscillator();
      oscillator.type='sawtooth';
      oscillator.frequency.value=hz;
      const filter=context.createBiquadFilter();
      filter.type='lowpass';
      filter.frequency.value=198;
      const gain=context.createGain();
      gain.gain.value=.037;
      play(oscillator,[filter,gain,layer],at);
    }
    const noise=context.createBufferSource();
    noise.buffer=texture(true);
    noise.loop=true;
    const air=context.createBiquadFilter();
    air.type='bandpass';
    air.frequency.value=400;
    air.Q.value=.7;
    const volume=context.createGain();
    volume.gain.value=.032;
    play(noise,[air,volume,layer],at);
    noise.addEventListener('ended',()=>layer.disconnect(),{once:true});
  }

  function prepareReverb() {
    if (reverb) return reverb;
    const ir=context.createBuffer(2,context.sampleRate*3,context.sampleRate);
    for (let channel=0;channel<2;channel++) {
      const impulse=ir.getChannelData(channel);
      let body=0;
      for (let i=0;i<impulse.length;i++) {
        const t=i/context.sampleRate;
        body=.72*body+.28*(random()*2-1);
        impulse[i]=body*Math.min(1,t/.022)*Math.exp(-2.8*t);
      }
    }
    reverb=context.createConvolver();
    reverb.buffer=ir;
    const wet=context.createGain();
    wet.gain.value=.46;
    reverb.connect(wet).connect(slowMotion);
    return reverb;
  }

  function stopCharge(at: number, fade=.05) {
    if (!charge) return;
    charge.gain.gain.cancelScheduledValues(at);
    charge.gain.gain.setTargetAtTime(0,at,fade/5);
    for (const voice of charge.voices) voice.stop(at+fade);
    charge=undefined;
  }

  function stopGripVent(at: number) {
    if (!gripVent) return;
    gripVent.gain.setTargetAtTime(0,at,.009);
    gripVent=undefined;
  }

  function ventCharge(at: number, strength: number, position: number) {
    stopGripVent(at);
    const pan=context.createStereoPanner(), level=context.createGain();
    pan.connect(level).connect(sfx);
    gripVent=level;
    const tail=at+.005;
    const weight=Math.sqrt(strength);
    pan.pan.setValueAtTime(position*.64,tail);
    pan.pan.setTargetAtTime(position*.20,tail+.047,.057);
    filteredNoise(tail,.039+.040*strength,1480+820*strength,740,
      (.027+.048*strength)*weight,pan,'bandpass',.009);
    filteredNoise(tail+.014,.107+.078*strength,730+580*strength,245,
      (.042+.074*strength)*weight,pan,'bandpass',.026);
    const seat=tone(tail+.020,128+59*strength,90+13*strength,.121+.096*strength,
      (.018+.036*strength)*weight,pan,.016);
    seat.addEventListener('ended',()=>{
      pan.disconnect();
      level.disconnect();
      if(gripVent===level)gripVent=undefined;
    },{once:true});
  }

  function followCharge(value: number, at=context.currentTime+.004, movement=0, pan=0) {
    if (!charge) {
      stopGripVent(at);
      prepareReverb();
      const gain=context.createGain(), filter=context.createBiquadFilter();
      gain.gain.value=0;
      filter.type='lowpass';
      filter.Q.value=.46;
      filter.frequency.value=165;
      filter.connect(gain).connect(sfx);
      const gripPan=context.createStereoPanner();
      gripPan.connect(sfx);
      const recording=recordings.get('s9');
      const voices=recording? [context.createBufferSource()] : (['sine','square'] as const).map((type,index)=>{
        const voice=context.createOscillator();
        voice.type=type;
        voice.frequency.value=73.42;
        const weight=context.createGain();
        weight.gain.value=index===0?.92:.08;
        play(voice,[weight,filter],at);
        return voice;
      });
      if(recording){
        const source=voices[0] as AudioBufferSourceNode;
        source.buffer=recording;source.loop=true;
        play(source,[filter],at);
      }
      voices.at(-1)?.addEventListener('ended',()=>{filter.disconnect();gain.disconnect();gripPan.disconnect();},{once:true});
      charge={voices,gain,filter,gripPan,gripAt:at,crackleAt:at+.14,heartbeatAt:at,full:false};
    }
    const energy=Math.min(1,Math.max(0,value));
    for (const voice of charge.voices) {
      if(voice instanceof OscillatorNode)voice.frequency.setTargetAtTime(73.42*2**energy,at,.037);
      else voice.playbackRate.setTargetAtTime(.65+1.50*energy,at,.045);
    }
    charge.filter.frequency.setTargetAtTime(165+1040*energy*energy,at,.052);
    charge.gain.gain.setTargetAtTime(.103*energy**.74,at,.047);
    if (energy>.16 && movement>.28 && at>=charge.gripAt) {
      charge.gripPan.pan.setTargetAtTime(Math.min(.72,Math.max(-.72,pan)),at,.024);
      filteredNoise(at,.086,980,490,.014+.037*movement,charge.gripPan,'bandpass',.012);
      charge.gripAt=at+.13;
    }
    if (energy>.12 && at>=charge.crackleAt) {
      const frequency=760+random()*1220;
      filteredNoise(at,.023,frequency,frequency*.70,.022*energy,sfx,'bandpass',.003);
      charge.crackleAt=at+(.052+.135*(1-energy))*(.73+random()*.78);
    }
    if (energy>.80 && at>=charge.heartbeatAt) {
      tone(at,52,43,.16,.092,sfx,.015);
      tone(at+.10,50,41,.11,.034,sfx,.010);
      charge.heartbeatAt=at+.43;
    }
    if (energy>=1 && !charge.full) {
      charge.full=true;
      tone(at,293.66,279,.24,.059,music,.009);
      tone(at+.013,587.33,570,.14,.024,music,.006);
      filteredNoise(at,.039,1750,1030,.051,sfx,'bandpass',.0025);
    }
  }

  function impact(at: number, reduced: boolean) {
    const {vacuum,slowStart,slowEnd,normalSpeed}=RELEASE_TIMING;
    const hit=at+vacuum;
    stopCharge(at,.028);
    const reflections=prepareReverb();
    // Ramp down quickly to avoid a digital click at the start of the silent beat.
    bus.gain.cancelScheduledValues(at);
    bus.gain.setValueAtTime(1,at);
    bus.gain.linearRampToValueAtTime(0,at+.004);
    bus.gain.setValueAtTime(1,hit);
    const volume=reduced?.5:1;
    const filter=slowMotion.frequency;
    filter.cancelScheduledValues(at);
    filter.setValueAtTime(openFilter,hit);
    if (!reduced) {
      filter.exponentialRampToValueAtTime(800,at+slowStart+.018);
      filter.setValueAtTime(800,at+slowEnd);
      filter.exponentialRampToValueAtTime(openFilter,at+normalSpeed);
    }
    if(sample('s10',hit,sfx,2.5,.87*volume))return;
    tone(hit,90,29,1.08,.91*volume,bus,.009);
    tone(hit,147,58,.38,.22*volume,bus,.006);
    tone(hit,1080,690,.057,.11*volume,sfx,.003);
    filteredNoise(hit,.078,2870,1020,.18*volume,sfx,'bandpass',.003);
    filteredNoise(hit+.016,.70,4600,420,.34*volume,sfx,'lowpass',.016);
    filteredNoise(hit+.043,.61,1560,360,.20*volume,reflections,'lowpass',.031);
    const contacts=getContacts?.();
    if (contacts) {
      const metal=context.createBiquadFilter();
      metal.type='highpass';
      metal.frequency.value=1120;
      metal.Q.value=Math.SQRT1_2;
      metal.connect(sfx);
      const hits=[
        {delay:.42,rate:1.39,pan:-.69,level:.19},
        {delay:.60,rate:1.12,pan:.77,level:.17},
        {delay:.87,rate:.92,pan:-.34,level:.12},
      ];
      let pending=0;
      for (const {level,...part} of hits) {
        const cue=scheduleRecordedCue(context,metal,contacts,{...part,clip:'latch',duration:.245,level:level*volume},
          hit,()=>{
            if(cue)live.delete(cue.source);
            if(--pending===0)metal.disconnect();
          });
        if(cue){pending++;live.add(cue.source);}
      }
      if(!pending)metal.disconnect();
    }
    const chipPans=[-.82,.66,-.37,.90,.21].map(position=>{
      const pan=context.createStereoPanner();
      pan.pan.value=position;
      pan.connect(sfx);
      return pan;
    });
    // The pitch falls as the fragments cool. Bring out the inharmonic
    // partials as the slow-motion filter opens after the first scatter.
    const chipCount=12;
    for (let index=0;index<chipCount;index++) {
      const scatter=(index+random())/chipCount;
      const moment=hit+.17+1.68*scatter**1.58;
      const pan=chipPans[index%chipPans.length];
      const hz=(810+random()*720)*(1-.42*scatter);
      const decay=.085+.08*(1-scatter);
      const level=(.044+random()*.045)*(1-.62*scatter)*volume;
      const chip=tone(moment,hz,hz*.957,decay,level,pan,.003);
      if (!contacts && moment>=at+slowEnd-.06) {
        tone(moment+.002,hz*2.63,hz*2.57,.058,.40*level,pan,.0025);
      }
      if (index>=chipCount-chipPans.length) chip.addEventListener('ended',()=>pan.disconnect(),{once:true});
    }
  }

  function metalNote(at:number,letter:number,gain:number,duration:number,position:number,sweep:boolean,id:'s5'|'s8'){
    const fundamental=forgeNotes[letter];
    if (!fundamental) return;
    const pan=context.createStereoPanner();
    pan.pan.value=position;
    pan.connect(music);
    const clip=sample(id,at,pan,duration,gain*.56,fundamental/forgeNotes[0]);
    if(clip){
      clip.addEventListener('ended',()=>pan.disconnect(),{once:true});
      return;
    }
    for (const [index,ratio] of harmonics.entries()) {
      tone(at,fundamental*ratio,fundamental*ratio,duration*(1-index*(.20/1.35)),
        [.14,.070,.034,.015][index]*gain,pan,.004);
    }
    if(!sweep)tone(at,62,51,.12,.16*gain,sfx);
    filteredNoise(at,.025,3020,1700,.065*gain,pan,'bandpass',.003);
    const cleanup=context.createConstantSource();
    cleanup.offset.value=0;
    play(cleanup,[pan],at,at+duration+.021);
    cleanup.addEventListener('ended',()=>pan.disconnect(),{once:true});
  }

  function wordChord(at:number){
    if(pad)return;
    const volume=context.createGain(), filter=context.createBiquadFilter();
    volume.gain.setValueAtTime(0,at);
    volume.gain.linearRampToValueAtTime(.116,at+1.5);
    filter.type='lowpass';
    filter.frequency.value=900;
    filter.Q.value=.44;
    filter.connect(volume).connect(music);
    const custom=recordings.get('s6');
    if(custom){
      const source=context.createBufferSource();
      source.buffer=custom;source.loop=true;
      play(source,[filter],at);
      source.addEventListener('ended',()=>volume.disconnect(),{once:true});
      pad={notes:[],recording:source,filter,volume};
      return;
    }
    const notes=chordNotes.map((frequency,index)=>{
      const voice=context.createOscillator(), balance=context.createGain();
      voice.type='sawtooth';
      voice.frequency.setValueAtTime(frequency,at);
      balance.gain.value=[.57,.33,.23][index];
      play(voice,[balance,filter],at);
      return voice;
    });
    notes[2].addEventListener('ended',()=>{filter.disconnect();volume.disconnect();},{once:true});
    pad={notes,filter,volume};
  }

  function shimmer(at:number){
    const duration=INTRO_TIMING.shimmerDuration;
    const pan=shimmerPan=context.createStereoPanner();
    const shape=context.createGain(),tremolo=context.createOscillator(),depth=context.createGain();
    pan.pan.setValueAtTime(-.68,at);
    pan.connect(music);
    const custom=sample('s7',at,pan,duration,.25);
    if(custom){
      custom.addEventListener('ended',()=>{
        pan.disconnect();
        if(shimmerPan===pan)shimmerPan=undefined;
      },{once:true});
      return;
    }
    shape.gain.value=.64;
    shape.connect(pan);
    tremolo.frequency.value=18;
    depth.gain.value=.33;
    depth.connect(shape.gain);
    play(tremolo,[depth],at,at+duration+.015);
    for(let index=0;index<6;index++){
      const hz=4000+(index+random())*(4000/6);
      tone(at+index*.021,hz,hz*.984,duration-index*.021,.008-index*.00055,shape,.048+index*.008);
    }
    tremolo.addEventListener('ended',()=>{
      depth.disconnect();shape.disconnect();pan.disconnect();
      if(shimmerPan===pan)shimmerPan=undefined;
    },{once:true});
  }

  function ribbonFlight(at:number){
    if(flightAir)return;
    wordChord(at);
    const air=context.createBufferSource();
    air.buffer=recordings.get('s11')??texture(true);
    air.loop=true;
    const filter=context.createBiquadFilter(),volume=context.createGain(),pan=context.createStereoPanner();
    filter.type='bandpass';
    filter.frequency.value=475;
    filter.Q.value=.72;
    volume.gain.value=0;
    play(air,[filter,volume,pan,ambience],at);
    nextFlightSample=at;
    flightAir={filter,volume,pan};
  }

  function followFlight(progress:number,speed:number,at=context.currentTime+.004){
    if(!flightAir||!pad||fadingToForest||at<nextFlightSample)return;
    nextFlightSample=at+.058;
    const motion=Math.min(1,Math.max(0,speed/90));
    const ascent=Math.min(1,Math.max(0,(progress-INTRO_TRANSIT.ribbons)/(.42-INTRO_TRANSIT.ribbons)));
    const settle=Math.min(1,Math.max(0,(progress-.47)/.30));
    const interval=2**(3*(ascent*ascent*(3-2*ascent))/12);
    pad.notes.forEach((voice,index)=>voice.frequency.setTargetAtTime(chordNotes[index]*interval,at,.23));
    pad.recording?.detune.setTargetAtTime(1200*Math.log2(interval),at,.23);
    pad.filter.frequency.setTargetAtTime(690+460*ascent,at,.22);
    pad.volume.gain.setTargetAtTime((.105+ascent*.105)*(1-.69*settle),at,.24);
    flightAir.filter.frequency.setTargetAtTime(445+1440*motion,at,.10);
    flightAir.volume.gain.setTargetAtTime((.055+.185*motion)*Math.min(1,ascent*3.9)*(1-.81*settle),at,.16);
    flightAir.pan.pan.setTargetAtTime((ascent-.50)*.57,at,.18);
  }

  function ridgeChord(at:number){
    const duration=2;
    if(sample('s12',at,music,duration,.59))return;
    const filter=context.createBiquadFilter();
    filter.type='lowpass';
    filter.Q.value=.45;
    filter.frequency.setValueAtTime(875,at);
    filter.frequency.exponentialRampToValueAtTime(1420,at+.40);
    filter.frequency.exponentialRampToValueAtTime(615,at+duration);
    filter.connect(music);
    for(const [index,hz] of [174.61,261.63,415.30].entries()){
      tone(at,hz*.5,hz*.5,duration,[.114,.049,.031][index],filter,.18,'triangle');
      tone(at,hz,hz,duration,[.076,.060,.044][index],filter,.32,'sawtooth');
      tone(at+.071,hz*2,hz*2,duration-.071,[.046,.038,.026][index],filter,.40,'triangle');
    }
    const cleanup=context.createConstantSource();
    cleanup.offset.value=0;
    play(cleanup,[filter],at,at+duration+.03);
    cleanup.addEventListener('ended',()=>filter.disconnect(),{once:true});
  }

  function fadeToForest(at:number){
    if(fadingToForest)return;
    fadingToForest=true;
    const end=at+INTRO_TRANSIT.crossfadeSeconds;
    bus.gain.cancelScheduledValues(at);
    bus.gain.setValueAtTime(1,at);
    bus.gain.linearRampToValueAtTime(0,end);
    for(const source of sustained)source.stop(end+.01);
  }

  function cue(event: IntroCue, at = context.currentTime+.004) {
    switch(event.kind) {
      case 'enter':
        drone(at);
        if(sample('s0',at,sfx,.75))break;
        tone(at,1760,1760,.6,.053,sfx);
        tone(at,72,54,.70,.056,sfx,.025);
        break;
      case 'riser': {
        const span=INTRO_TIMING.warpExit-INTRO_TIMING.riser;
        if(sample('s2',at,sfx,span,.57))break;
        filteredNoise(at,span,200,6000,.37,sfx,'bandpass',span*.83);
        tone(at,80,800,span,.054,sfx,span*.78);
        break;
      }
      case 'warp-vacuum':
        if (currentAmbience) currentAmbience.gain.setTargetAtTime(.00002,at,.011);
        break;
      case 'warp-exit':
        if(!sample('s3',at,sfx,.9)){
          tone(at,120,30,.80,.66,sfx);
          filteredNoise(at,.08,2300,1950,.14,sfx,'highpass',.004);
        }
        if (currentAmbience) currentAmbience.gain.setTargetAtTime(1,at+.087,.24);
        break;
      case 'flyby': {
        const pan=shipPan=context.createStereoPanner();
        pan.pan.setValueAtTime(-.92,at);
        pan.connect(sfx);
        const span=INTRO_TIMING.flybyDuration-INTRO_TIMING.flybySoundLead;
        const custom=sample('s4',at,pan,span,.54);
        if(custom){
          custom.addEventListener('ended',()=>{
            pan.disconnect();
            if(shipPan===pan)shipPan=undefined;
          },{once:true});
          break;
        }
        filteredNoise(at,span,1120,395,.43,pan,'bandpass',.46);
        const engine=context.createOscillator();
        engine.type='sawtooth';
        engine.frequency.setValueAtTime(130.8,at);
        engine.frequency.exponentialRampToValueAtTime(92.5,at+span);
        const filter=context.createBiquadFilter();
        filter.type='lowpass';
        filter.frequency.value=510;
        play(engine,[filter,envelope(at,span,.061,.24),pan],at,at+span);
        engine.addEventListener('ended',()=>{
          pan.disconnect();
          if (shipPan===pan) shipPan=undefined;
        },{once:true});
        break;
      }
      case 'forge':
        metalNote(at,event.letter,1,1.35,-.64+event.letter*(1.28/6),false,'s5');
        break;
      case 'word-chord':
        wordChord(at);
        break;
      case 'highlight':
        shimmer(at);
        break;
      case 'metal-note':
        metalNote(at,event.letter,event.velocity*(event.sweep?.38:.74),
          event.sweep?.31:.69,Math.max(-.85,Math.min(.85,event.pan)),event.sweep,'s8');
        break;
      case 'charge-cancel':
        stopCharge(at,event.vent ? .06+.04*event.vent.strength : .05);
        if(event.vent)ventCharge(at,event.vent.strength,event.vent.pan);
        break;
      case 'release':
        impact(at,event.reducedMotion);
        break;
      case 'ribbon-flight':
        ribbonFlight(at);
        break;
      case 'ridge-chord':
        ridgeChord(at);
        break;
      case 'rainforest':
        sample('s13',at,ambience,INTRO_TRANSIT.crossfadeSeconds,.52);
        fadeToForest(at);
        break;
    }
  }

  function silence(seconds = .07) {
    const at=context.currentTime;
    const fade=Math.max(.02,seconds);
    stopCharge(at,fade);
    stopGripVent(at);
    slowMotion.frequency.cancelScheduledValues(at);
    slowMotion.frequency.setTargetAtTime(openFilter,at,.025);
    bus.gain.cancelScheduledValues(at);
    bus.gain.setTargetAtTime(0,at,fade/5);
    for (const source of live) source.stop(at+fade);
    currentAmbience=undefined;
    pad=flightAir=undefined;
    shipPan=undefined;
    shimmerPan=undefined;
    fadingToForest=false;
  }

  return {
    cue, silence, followCharge, followFlight,
    resume() {
      if (currentAmbience||fadingToForest) return false;
      const at=context.currentTime;
      bus.gain.cancelScheduledValues(at);
      bus.gain.setTargetAtTime(1,at,.025);
      drone(at+.004);
      return true;
    },
    start() {
      const at=context.currentTime;
      if (live.size) silence();
      bus.gain.cancelScheduledValues(at);
      bus.gain.setValueAtTime(1,at);
      cue({kind:'enter'});
    },
    followFlyby(pan:number,at=context.currentTime+.003) {
      shipPan?.pan.setTargetAtTime(Math.min(1,Math.max(-1,pan)),at,.027);
    },
    followShimmer(pan:number,at=context.currentTime+.003){
      shimmerPan?.pan.setTargetAtTime(pan,at,.032);
    },
    dispose() {
      silence(.02);
      bus.disconnect();
      compressor.disconnect();
    },
  };
}
