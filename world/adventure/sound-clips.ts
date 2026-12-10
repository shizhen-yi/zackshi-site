// AudioBuffer offsets in seconds for the locally hosted recorded cue sprite.
export const SOUND_CLIPS = {
  bowl: [0.05, 3.35],
  bell: [3.45, 2.05],
  latch: [5.55, 0.32],
  rush: [5.92, 2.65],
  rock: [8.62, 0.44],
  ridge: [9.11, 2.45],
  night: [11.61, 8.2],
  stone1: [19.86, 0.372917],
  stone2: [20.282917, 0.356667],
  stone3: [20.689583, 0.331625],
  stone4: [21.071208, 0.322625],
  stone5: [21.443833, 0.330917],
  stone6: [21.82475, 0.342083],
  earth1: [22.216833, 0.442542],
  earth2: [22.709375, 0.40575],
  earth3: [23.165125, 0.319583],
  earth4: [23.534708, 0.340208],
  earth5: [23.924917, 0.299542],
  earth6: [24.274458, 0.329458],
  // Offsets in the separate spring-step sprite.
  spring1: [0.04, 0.32],
  spring2: [0.44, 0.32],
  spring3: [0.84, 0.32],
  spring4: [1.24, 0.32],
} as const;

export type CueMix = {clip:keyof typeof SOUND_CLIPS; level:number; rate?:number; pan?:number; delay?:number; duration?:number; trimStart?:number};

// Clear the lead-in before the recorded impact when a clip is played by a
// planted foot. Keep a few milliseconds of attack for the gain ramp.
export const FOOTSTEP_TRIM: Partial<Record<keyof typeof SOUND_CLIPS,number>> = {
  stone4:.005,
  earth1:.010, earth2:.029, earth3:.004, earth4:.029, earth5:.004, earth6:.010,
  spring1:.032, spring2:.032, spring3:.017,
};

export const INTRO_WORLD_CONTACTS = {
  arch: [{clip:'bowl',level:.25,rate:.83,pan:-.36}],
  land: [
    {clip:'rock',level:.43,rate:.70},
    {clip:'earth2',level:.17,rate:.92,delay:.05,trimStart:FOOTSTEP_TRIM.earth2},
  ],
} as const satisfies Record<string,readonly CueMix[]>;

const decodedCuePadding = new WeakMap<AudioBuffer,number>();

function cuePadding(buffer: AudioBuffer) {
  const cached = decodedCuePadding.get(buffer);
  if (cached !== undefined) return cached;
  // Decoders differ in how much MP3 priming they retain. Locate the first
  // stone impact, whose authored attack starts one 3 ms window into its clip.
  const rate = buffer.sampleRate;
  const window = Math.max(1,Math.round(.003*rate));
  const marker = Math.round(SOUND_CLIPS.stone1[0]*rate);
  let padding = 0;
  if (marker+window*32 <= buffer.length) {
    const pcm = buffer.getChannelData(0);
    const power = new Float64Array(32);
    let peak = 0;
    for (let bin=0;bin<power.length;bin++) {
      const start=marker+bin*window;
      let sum=0;
      for(let sample=start;sample<start+window;sample++)sum+=pcm[sample]*pcm[sample];
      power[bin]=sum;
      peak=Math.max(peak,sum);
    }
    const hit = power.findIndex(value=>value>=peak*.04);
    if (peak>0 && hit>1) padding=Math.min(.054,(hit-1)*window/rate);
  }
  decodedCuePadding.set(buffer,padding);
  return padding;
}

export function scheduleRecordedCue(context:BaseAudioContext,destination:AudioNode,buffer:AudioBuffer,
  mix:CueMix,moment:number,onEnded?:()=>void) {
  const [start,available]=SOUND_CLIPS[mix.clip];
  const trim=mix.trimStart??0;
  const offset=start+trim+(mix.clip.startsWith('spring')?0:cuePadding(buffer));
  const length=Math.min(available-trim,mix.duration??available);
  if(offset+length>buffer.duration+.025)return;
  const source=context.createBufferSource(), gain=context.createGain(), pan=context.createStereoPanner();
  const rate=mix.rate??1;
  const when=Math.max(context.currentTime,moment+(mix.delay??0));
  const end=when+length/rate;
  source.buffer=buffer;
  source.playbackRate.value=rate;
  gain.gain.setValueAtTime(0,when);
  gain.gain.linearRampToValueAtTime(mix.level,when+.010);
  gain.gain.setValueAtTime(mix.level,end-.023);
  gain.gain.linearRampToValueAtTime(0,end);
  pan.pan.value=Math.min(1,Math.max(-1,mix.pan??0));
  source.connect(gain).connect(pan).connect(destination);
  source.onended=()=>{
    onEnded?.();
    source.disconnect();
    gain.disconnect();
    pan.disconnect();
  };
  source.start(when,offset,length);
  return {source,gain};
}
