import assert from 'node:assert/strict';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import ts from 'typescript';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(process.env.INTRO_AUDIO_OUTPUT || root+'/docs/intro-audio');
const origin='http://intro-audio.test';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--no-proxy-server']});

try {
  const page=await browser.newPage();
  // The renderer reads local sources through Playwright's request handlers.
  // The OfflineAudioContext graph has no device destination.
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><script type="importmap">'+
      '{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'});
    if(url.pathname==='/audio/intro/catalog.json'){
      const files=await readdir(resolve(root,'public/audio/intro')).catch(()=>[]);
      return route.fulfill({json:files.filter(file=>/^s(?:[0-9]|1[0-3])\.mp3$/.test(file)).map(file=>file.slice(0,-4))});
    }
    if(/^\/audio\/intro\/s(?:[0-9]|1[0-3])\.mp3$/.test(url.pathname)){
      const data=await readFile(resolve(root,'public'+url.pathname)).catch(()=>null);
      return data?route.fulfill({contentType:'audio/mpeg',body:data}):route.fulfill({status:404,body:''});
    }
    if(!/^\/(world\/adventure|node_modules\/three)\/[a-zA-Z0-9_/.-]+$/.test(url.pathname))return route.abort();
    let file=resolve(root,'.'+url.pathname);
    if(!file.startsWith(root+'/world/adventure/')&&!file.startsWith(root+'/node_modules/three/'))return route.abort();
    if(!/\.(ts|js|mp3|wav)$/.test(file))file+='.ts';
    try {
      const data=await readFile(file);
      if(file.endsWith('.ts')){
        const transpiled=ts.transpileModule(data.toString(),{compilerOptions:{
          target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022,
        }});
        return route.fulfill({contentType:'application/javascript',body:transpiled.outputText});
      }
      return route.fulfill({body:data,contentType:file.endsWith('.js')?'application/javascript':
        file.endsWith('.mp3')?'audio/mpeg':'audio/wav'});
    }catch{return route.fulfill({status:404,body:''});}
  });
  await page.goto(origin);
  const result=await page.evaluate(async()=>{
    const directory='/world/adventure/';
    const [{INTRO_TIMING:t,INTRO_TRANSIT:transit,INTRO_WORD_FINISHED,introTransitPace,introShimmerPan,RELEASE_TIMING},
      {createIntroAudio,INTRO_FLIGHT_AMBIENCE,INTRO_MASTER_GAIN,revealRecordedAmbience},
      {createOpeningAir}, {createRainforestAudio,rainforestArrival,rainforestWaterArrival},
      {INTRO_WORLD_CONTACTS,scheduleRecordedCue}, {SPAWN}, {loadedIntroRecordings,preloadIntroRecordings}]=await Promise.all([
      import(directory+'intro-timeline.ts'),import(directory+'intro-audio.ts'),import(directory+'opening-air.ts'),
      import(directory+'rainforest-audio.ts'),import(directory+'sound-clips.ts'),import(directory+'terrain.ts'),
      import(directory+'intro-recordings.ts'),
    ]);
    const rate=48000, step=1/60;
    const start=.015, chargeAt=6.30, releasedAt=chargeAt+t.chargeDuration+.30;
    const flightStart=releasedAt+RELEASE_TIMING.vacuum;
    const frames=[{at:flightStart,progress:0}];
    let progress=0;
    while(progress<transit.land){
      progress=Math.min(1,progress+step*introTransitPace(progress,false)/transit.duration);
      frames.push({at:flightStart+(frames.length*step),progress});
    }
    const land=frames.at(-1).at;
    const arrival=frames.find(frame=>frame.progress>=transit.rainforest).at;
    const length=Math.ceil((Math.max(land,arrival+transit.crossfadeSeconds)+2.7)*rate);
    const ctx=new OfflineAudioContext(2,length,rate);
    const master=ctx.createGain();
    master.gain.value=INTRO_MASTER_GAIN;
    master.connect(ctx.destination);
    const scene=ctx.createGain();
    scene.gain.value=0;
    scene.connect(master);
    await preloadIntroRecordings();
    async function decode(name){
      const response=await fetch(directory+'recordings/'+name);
      if(!response.ok)throw new Error('Missing opening recording: '+name);
      return ctx.decodeAudioData(await response.arrayBuffer());
    }
    const [wind,forest,cascades,pool,contact]=await Promise.all([
      decode('recorded-wind.mp3'),decode('recorded-rainforest.mp3'),decode('recorded-cascades.wav'),
      decode('recorded-spring-pool.wav'),decode('recorded-cues.mp3'),
    ]);
    const score=createIntroAudio(ctx,master,loadedIntroRecordings(),()=>contact);
    const breeze=ctx.createBufferSource();
    breeze.buffer=wind;
    breeze.loop=true;
    const air=createOpeningAir(ctx,breeze,scene,0);
    breeze.start();
    const canopy=createRainforestAudio(ctx,scene);
    canopy.addForest(forest);
    canopy.addFalls(cascades);
    canopy.addWater(pool);
    const cues=[];
    function mark(id,at,description){
      cues.push({id,seconds:Number(at.toFixed(4)),description});
    }
    function cue(id,event,at,description){
      mark(id,at,description);
      score.cue(event,at);
    }
    cue('S0',{kind:'enter'},start,'Enter with sound');
    mark('S1',start,'Space ambience starts');
    cue('S2',{kind:'riser'},start+t.riser,'Warp riser');
    score.cue({kind:'warp-vacuum'},start+t.warpVacuum);
    cue('S3',{kind:'warp-exit'},start+t.warpExit,'Warp exit');
    const shipTime=start+t.warpExit+t.flybySoundLead;
    cue('S4',{kind:'flyby'},shipTime,'Courier engine crosses left to right');
    for(let part=0;part<=60;part++){
      const fraction=part/60;
      score.followFlyby(-1+2*fraction,shipTime+fraction*(t.flybyDuration-t.flybySoundLead));
    }
    for(let letter=0;letter<t.letterCount;letter++){
      cue('S5',{kind:'forge',letter},start+t.firstLetter+letter*t.letterSpacing+t.letterImpact,
        'Metal letter '+ 'ZACKSHI'[letter]);
    }
    cue('S6',{kind:'word-chord'},start+INTRO_WORD_FINISHED,'Last letter settles into the title chord');
    cue('S7',{kind:'highlight'},start+t.shimmer,'Highlight crosses the name');
    for(let part=0;part<=48;part++){
      const age=t.shimmer+part/48*t.shimmerDuration;
      score.followShimmer(introShimmerPan(age),start+age);
    }
    for(const [seconds,letter,pan] of [[4.83,0,-.60],[5.31,2,-.22],[5.81,6,.65]]){
      cue('S8',{kind:'metal-note',letter,velocity:.92,pan,sweep:false},seconds,
        'Strike '+ 'ZACKSHI'[letter]);
    }
    mark('S9',chargeAt,'Charge begins');
    for(let part=0;part<=Math.round((releasedAt-chargeAt)/step)-1;part++){
      const held=part*step;
      const stroke=Math.min(1,Math.max(0,(held-.44)/.43));
      score.followCharge(Math.min(1,held/t.chargeDuration),chargeAt+held,
        .82*Math.sin(Math.PI*stroke),-.58+1.16*stroke);
    }
    cue('S10',{kind:'release',reducedMotion:false},releasedAt,'Release and forty milliseconds of silence');
    const impact=releasedAt+RELEASE_TIMING.vacuum;
    scene.gain.setTargetAtTime(INTRO_FLIGHT_AMBIENCE,releasedAt+RELEASE_TIMING.normalSpeed,.24);
    const valleyListener={x:SPAWN.x,z:SPAWN.z,rightX:1,rightZ:0};
    let passed=0;
    for(const {at,progress:current} of frames){
      if(passed<transit.ribbons && current>=transit.ribbons)
        cue('S11',{kind:'ribbon-flight'},at,'Star ribbons gather speed');
      if(passed<transit.ridge && current>=transit.ridge)
        cue('S12',{kind:'ridge-chord'},at,'Particles form the ridge');
      if(passed<transit.arch && current>=transit.arch)
        for(const part of INTRO_WORLD_CONTACTS.arch)scheduleRecordedCue(ctx,master,contact,part,at);
      if(passed<transit.rainforest && current>=transit.rainforest){
        cue('S13',{kind:'rainforest'},at,'Rainforest and wind crossfade');
        revealRecordedAmbience(scene.gain,at);
      }
      const speed=(34+61*Math.sin(Math.PI*Math.min(1,current/.64)))*
        Math.max(.25,1-Math.max(0,current-.55)*1.95);
      score.followFlight(current,speed,at);
      const forestPresence=rainforestArrival(current), waterPresence=rainforestWaterArrival(current);
      canopy.follow(SPAWN.x,SPAWN.z,1,0,forestPresence,waterPresence,at);
      air.follow(current,forestPresence,at,valleyListener);
      passed=current;
    }
    for(const part of INTRO_WORLD_CONTACTS.land)scheduleRecordedCue(ctx,master,contact,part,land);
    for(let at=land;at<length/rate;at+=.14)
      air.followValley(SPAWN.x,SPAWN.z,1,0,true,at);

    const audio=await ctx.startRendering();
    const channels=[audio.getChannelData(0),audio.getChannelData(1)];
    const bytes=new Uint8Array(44+audio.length*6);
    const view=new DataView(bytes.buffer);
    function word(offset,id){for(const [index,char] of Array.from(id).entries())bytes[offset+index]=char.charCodeAt(0);}
    word(0,'RIFF');view.setUint32(4,bytes.length-8,true);word(8,'WAVE');word(12,'fmt ');
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
    view.setUint32(24,rate,true);view.setUint32(28,rate*6,true);view.setUint16(32,6,true);
    view.setUint16(34,24,true);word(36,'data');view.setUint32(40,bytes.length-44,true);
    let peak=0, peakAt=0, subBeforeHit=0, canopySquare=0, canopyFrames=0;
    const waveform=[];
    const blockSize=rate/100;
    for(let frame=0;frame<audio.length;frame++){
      if(frame%blockSize===0)waveform.push(0);
      for(let channel=0;channel<2;channel++){
        const source=channels[channel][frame];
        const abs=Math.abs(source);
        if(abs>peak){peak=abs;peakAt=frame/rate;}
        if(frame/rate>=releasedAt+.014&&frame/rate<impact+.004)subBeforeHit=Math.max(abs,subBeforeHit);
        if(frame/rate>Math.max(land,arrival+transit.crossfadeSeconds)+.48){
          canopySquare+=source*source;canopyFrames++;
        }
        waveform[waveform.length-1]=Math.max(abs,waveform[waveform.length-1]);
        const sample=Math.round(Math.max(-1,Math.min(1,source))*8388607);
        const offset=44+frame*6+channel*3;
        bytes[offset]=sample&255;bytes[offset+1]=(sample>>8)&255;bytes[offset+2]=(sample>>16)&255;
      }
    }
    let binary='';
    for(let start=0;start<bytes.length;start+=32768)
      binary+=String.fromCharCode(...bytes.subarray(start,start+32768));
    return {wav:btoa(binary),cues,report:{
      seconds:audio.duration,sampleRate:rate,channels:2,bitDepth:24,peakDbfs:20*Math.log10(peak),peakAt,impact,
      releasedAt,land,arrival,crossfadeSeconds:transit.crossfadeSeconds,vacuumPeak:subBeforeHit,
      canopyTailRms:Math.sqrt(canopySquare/canopyFrames),intervalMs:10,
      waveform:waveform.map(value=>Number(value.toFixed(5))),
    }};
  });
  const report=result.report;
  assert.equal(new Set(result.cues.map(cue=>cue.id)).size,14);
  assert(report.peakDbfs<=-1,JSON.stringify({peak:report.peakDbfs}));
  assert(report.peakAt>=report.impact&&report.peakAt<report.impact+.65,JSON.stringify({peakAt:report.peakAt,impact:report.impact}));
  assert(report.vacuumPeak<.003,JSON.stringify({vacuumPeak:report.vacuumPeak}));
  assert(report.canopyTailRms>.0005,JSON.stringify({canopyTailRms:report.canopyTailRms}));
  await mkdir(output,{recursive:true});
  await writeFile(resolve(output,'intro-preview.wav'),Buffer.from(result.wav,'base64'));
  await writeFile(resolve(output,'intro-preview-cues.json'),JSON.stringify(result.cues,null,2)+'\n');
  await writeFile(resolve(output,'intro-preview-waveform.json'),JSON.stringify(report,null,2)+'\n');
  if(output===resolve(root,'docs/intro-audio')){
    // Keep the small cue map available to TypeScript when packaging excludes docs.
    const timeline={duration:report.seconds,land:report.land,cues:result.cues};
    await writeFile(resolve(root,'world/adventure/intro-preview-data.json'),JSON.stringify(timeline,null,2)+'\n');
  }
  console.log(JSON.stringify({seconds:report.seconds,peakDbfs:report.peakDbfs,peakAt:report.peakAt,
    impact:report.impact,canopyTailRms:report.canopyTailRms,output}));
} finally {await browser.close();}

