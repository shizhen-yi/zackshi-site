import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const base = process.env.INTRO_URL || 'http://127.0.0.1:9446';
const output = resolve(process.env.INTRO_SHOTS_DIR || 'docs/intro-shots', process.env.INTRO_STAGE || 'phase-one');
const quality = process.env.INTRO_QUALITY || 'auto';
const desktop = {width: 1440, height: 900};
const narrow = {width: 390, height: 844};
const milestones = [
  [.4,'0.4-stars'], [1.1,'1.1-warp'], [1.42,'1.42-flash'], [1.5,'1.5-exit'],
  [2.4,'2.4-forge'], [4.2,'4.2-poster'], [6,'6.0-idle'],
];
const samples = [];
const releaseTimes=[.05,.20,.50,1,3,5];
const releaseLabel=seconds=>'release-'+seconds.toFixed(2);

function installProbe({preset,timedShots,releaseShots}) {
  localStorage.setItem('zackshi.muted','1');
  localStorage.setItem('zackshi.quality',preset);
  const connect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(destination,...rest){
    return destination===this.context.destination?destination:Reflect.apply(connect,this,[destination,...rest]);
  };
  HTMLMediaElement.prototype.play=function(){this.muted=true;return Promise.resolve();};
  const probe=window.introCapture={frames:[],images:{},releaseAt:undefined,chargeAt:undefined,readyAt:undefined,landedAt:undefined};
  window.addEventListener('keyup',event=>{
    if(event.code==='Space'&&document.querySelector('.adv-gravity')?.dataset.phase==='charged') probe.releasedAt=performance.now();
  },{capture:true});
  if(timedShots.length||releaseShots.length){
    // Capture each early beat directly from the framebuffer. A queued
    // screenshot can otherwise present the flash in place of the warp.
    const channel=new EventTarget();
    Object.defineProperty(window,'__THREE_DEVTOOLS__',{value:channel});
    channel.addEventListener('observe',({detail:renderer})=>{
      if(!renderer?.isWebGLRenderer)return;
      const render=renderer.render;
      renderer.render=function(...args){
        const result=Reflect.apply(render,this,args);
        const {introTime,prologuePhase}=this.domElement.parentElement?.dataset??{};
        const leaving=prologuePhase==='transit' && probe.releasedAt!==undefined;
        const queue=leaving?releaseShots:timedShots;
        const next=queue[0];
        if(next && this.getRenderTarget()===null){
          const clock=leaving?(performance.now()-probe.releasedAt)/1000:Number(introTime);
          if(Number.isFinite(clock) && clock>=next[0]){
            queue.shift();
            probe.images[next[1]]={clock,png:this.domElement.toDataURL('image/png')};
          }
        }
        return result;
      };
    });
  }
  const before=performance.now();
  let last=before;
  function frame(now){
    const phase=document.querySelector('.adv-gravity')?.dataset.phase;
    const clock=Number(document.querySelector('.adventure-canvas')?.dataset.introTime);
    if (Number.isFinite(clock) && probe.readyAt===undefined) probe.readyAt=now;
    if (phase==='charging' && probe.chargeAt===undefined) probe.chargeAt=now;
    if (phase==='transit' && probe.releaseAt===undefined) probe.releaseAt=now;
    if (probe.releaseAt!==undefined && probe.landedAt===undefined && document.querySelector('.adv-hud__mission')) probe.landedAt=now;
    if (Number.isFinite(clock)) probe.frames.push({now,interval:now-last,clock,phase});
    last=now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

const browser = await chromium.launch({
  headless: true,
  ...(process.env.INTRO_CHROME ? {executablePath:process.env.INTRO_CHROME} : {channel:'chrome'}),
  args: ['--enable-gpu','--use-angle=metal','--no-proxy-server','--mute-audio','--disable-notifications','--noerrdialogs'],
});
await mkdir(output,{recursive:true});
try {
  const shorter = process.env.INTRO_POSTERS_ONLY === '1';
  const releaseOnly=process.env.INTRO_RELEASE_ONLY==='1';
  const requested=process.env.INTRO_VIEWS?.split(',');
  const cases = [
    {label:'desktop', viewport:desktop},
    {label:'narrow', viewport:narrow, compact:true},
    {label:'unbounded', viewport:desktop, font:'&introFont=unbounded', posterOnly:true},
    {label:'reduced', viewport:desktop, reducedMotion:'reduce', posterOnly:!releaseOnly},
  ].filter(item=>!requested||requested.includes(item.label));
  for (const item of cases) {
    const context=await browser.newContext({viewport:item.viewport,
      deviceScaleFactor:2,hasTouch:Boolean(item.compact)&&!releaseOnly,
      reducedMotion:item.reducedMotion || 'no-preference',
      locale:'zh-CN'});
    const measureOnly=process.env.INTRO_MEASURE_ONLY==='1';
    const timedShots=measureOnly||releaseOnly ? [] : item.posterOnly||shorter
      ? [[item.reducedMotion ? .75 : 4.2,'4.2-poster']]
      : milestones.filter(([time])=>time<6);
    const releaseShots=measureOnly||item.posterOnly||shorter ? [] : releaseTimes.map(time=>[time,releaseLabel(time)]);
    await context.addInitScript(installProbe,{preset:quality,timedShots,releaseShots});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{
      if(/GL_INVALID|GL_OUT_OF_MEMORY|WebGLProgram|ERROR: 0:/i.test(message.text())) errors.push(message.text());
    });
    await page.goto(base+'/zh?replay=1'+(item.font||''),{waitUntil:'domcontentloaded',timeout:30000});
    const save = async name => {
      if (!measureOnly) {
        const file=resolve(output,item.label+'-'+name+'.png');
        if([...timedShots,...releaseShots].some(([,label])=>label===name)){
          const image=await (await page.waitForFunction(label=>window.introCapture.images[label],
            name,{timeout:9000})).jsonValue();
          await writeFile(file,Buffer.from(image.png.split(',')[1],'base64'));
          return image.clock;
        }
        await page.screenshot({path:file,scale:'css',timeout:10000});
      }
      return page.evaluate(()=>Number(document.querySelector('.adventure-canvas')?.dataset.introTime));
    };
    const at=second=>page.waitForFunction(seconds=>Number(document.querySelector('.adventure-canvas')?.dataset.introTime)>=seconds,
      second,{timeout:40000});
    const record={label:item.label,errors,viewport:item.viewport,shots:{}};
    samples.push(record);
    const gate=page.locator('.adv-ritual[data-enter-gate]');
    const enter=gate.getByRole('button',{name:'开始',exact:true});
    if (!measureOnly && !releaseOnly && !item.posterOnly && !shorter) {
      await enter.waitFor({timeout:30000});
      await page.screenshot({path:resolve(output,item.label+'-entry-gate.png'),scale:'css'});
      record.gateCaptured=true;
    }
    const sound=gate.locator('.adv-ritual__sound');
    await sound.waitFor({timeout:30000});
    if(await sound.getAttribute('aria-label')==='静音')await sound.click();
    await enter.click({timeout:30000});
    if (item.posterOnly || shorter) {
      await at(item.reducedMotion ? .75 : 4.2);
      record.shots.poster=await save('4.2-poster');
    } else {
      for (const [time, name] of releaseOnly?[[item.reducedMotion ? .8 : 6,'idle']]:milestones) {
        await at(time);
        record.shots[name]=await save(name);
      }
      assert(await page.locator('.adv-gravity__caption').isVisible());
      await page.keyboard.down('Space');
      try {
        const hold=seconds=>page.waitForFunction(target=>performance.now()-window.introCapture.chargeAt>=target,
          seconds*1000,{timeout:10000});
        await hold(.8);
        await save('hold-0.8');
        await hold(1.6);
        await page.locator('.adv-gravity[data-phase="charged"]').waitFor({timeout:8000});
        await save('hold-1.6');
      } finally {
        await page.keyboard.up('Space');
      }
      await page.locator('.adv-gravity[data-phase="transit"]').waitFor({timeout:20000});
      for (const time of measureOnly?[5]:releaseTimes) {
        if(measureOnly) await page.waitForFunction(seconds=>performance.now()-window.introCapture.releasedAt>=seconds*1000,time,
          {timeout:20000});
        else record.shots[releaseLabel(time)]=await save(releaseLabel(time));
      }
      await page.locator('.adv-hud__mission').waitFor({timeout:35000});
      await save('arrival');
      record.landed=true;
    }
    const trace=await page.evaluate(()=>{
      const {frames,readyAt,chargeAt,releaseAt,releasedAt,landedAt}=window.introCapture;
      return {frames,readyAt,chargeAt,releaseAt,releasedAt,landedAt};
    });
    const summarize = frames => {
      const times=frames.map(frame=>frame.interval).sort((a,b)=>a-b);
      const total=times.reduce((sum,ms)=>sum+ms,0);
      return {frames:times.length,fps:times.length?1000*times.length/total:null,
        p95Ms:times[Math.floor(times.length*.95)]??null};
    };
    const visible=trace.frames.filter(frame=>frame.clock>.1&&(!trace.landedAt||frame.now<trace.landedAt));
    record.performance={full:summarize(visible),staging:summarize(visible.filter(frame=>frame.phase==='idle')),
      warp:summarize(visible.filter(frame=>frame.phase==='idle'&&frame.clock>=.8&&frame.clock<=1.4)),
      heat:summarize(visible.filter(frame=>['charging','charged'].includes(frame.phase))),
      impact:summarize(visible.filter(frame=>frame.now>trace.releasedAt && frame.now<trace.releasedAt+1360)),
      transit:summarize(visible.filter(frame=>frame.phase==='transit'))};
    // A fast title and explosion can hide a slow descent in the full average.
    // Count frames against each complete wall-clock second from release.
    const flightSeconds = Number.isFinite(trace.releasedAt) && Number.isFinite(trace.landedAt)
      ? Math.max(0,Math.floor((trace.landedAt-trace.releasedAt)/1000)) : 0;
    record.arrivalWindows = Array.from({length:flightSeconds},(_,index)=>{
      const start=trace.releasedAt+index*1000;
      const frames=visible.filter(frame=>frame.now>=start&&frame.now<start+1000);
      return {fromReleaseSeconds:index,fps:frames.length,p95Ms:summarize(frames).p95Ms};
    });
    record.trace=trace;
    assert.equal(errors.length,0,errors.join('\n'));
    await context.close();
    const slowest = record.arrivalWindows.reduce((a,b)=>!a||b.fps<a.fps?b:a,undefined);
    console.log(item.label,record.performance.full.fps?.toFixed(1),record.landed?'landed':'poster',
      ...(slowest?[`slowest release second ${slowest.fromReleaseSeconds}–${slowest.fromReleaseSeconds+1}: ${slowest.fps} FPS`]:[]));
  }
} finally {
  await writeFile(resolve(output,'capture.json'),JSON.stringify({base,quality,samples},null,2)+'\n');
  await browser.close();
}
