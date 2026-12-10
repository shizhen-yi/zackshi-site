export const INTRO_RECORDINGS=['s0','s1','s2','s3','s4','s5','s6','s7','s8','s9','s10','s11','s12','s13'] as const;
export type IntroRecording=typeof INTRO_RECORDINGS[number];

const recordings=new Map<IntroRecording,AudioBuffer>();
let preloaded:Promise<void>|undefined;

export function loadedIntroRecordings():ReadonlyMap<IntroRecording,AudioBuffer>{return recordings;}

export function preloadIntroRecordings(){
  return preloaded??=fetch('/audio/intro/catalog.json')
    .then(async response=>{
      const files:unknown=response.ok?await response.json():[];
      const available=Array.isArray(files)?INTRO_RECORDINGS.filter(id=>files.includes(id)):[];
      if(!available.length)return;
      // Decode optional files ahead of the entry gesture without opening an audio device.
      const decoder=new OfflineAudioContext(2,1,48000);
      await Promise.allSettled(available.map(async id=>{
        const recording=await fetch('/audio/intro/'+id+'.mp3');
        if(recording.ok)recordings.set(id,await decoder.decodeAudioData(await recording.arrayBuffer()));
      }));
    }).catch(()=>{
      preloaded=undefined;
    });
}
