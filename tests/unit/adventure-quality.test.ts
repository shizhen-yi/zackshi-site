import {describe,expect,test} from 'vitest';
import {prologueParticleBudget,sampleQuality,type QualityState} from '../../world/adventure/quality';
const initial:QualityState={ratio:1.5,slowSeconds:0,fastSeconds:0,particleScale:1,particleSlowSeconds:0,particleFastSeconds:0};
describe('adaptive graphics quality',()=>{
 test('brief loading stutter does not lower resolution',()=>{
  let s=sampleQuality(initial,25,3,1.5);s=sampleQuality(s,60,1,1.5);expect(s.ratio).toBe(1.5);expect(s.slowSeconds).toBe(0);
 });
 test('sustained slow rendering steps down, without dropping below native CSS resolution',()=>{
  let s=initial;for(let i=0;i<60;i++)s=sampleQuality(s,28,1,1.5);
  expect(s.ratio).toBe(1);
 });
 test('sustained 25fps on Retina returns to native detail after one grace interval',()=>{
  const before=sampleQuality(initial,25,4,1.5);
  expect(before.ratio).toBe(1.5);
  expect(sampleQuality(before,25,1,1.5).ratio).toBe(1);
 });
 test('a sustained 52fps plateau reduces supersampling instead of remaining stuck',()=>{
  let s=initial;for(let i=0;i<4;i++)s=sampleQuality(s,52,1,1.5);
  expect(s.ratio).toBe(1.5);
  s=sampleQuality(s,52,1,1.5);expect(s.ratio).toBe(1.35);
  expect(s.particleScale).toBe(1);
  for(let i=0;i<60;i++)s=sampleQuality(s,52,1,1.5);
  expect(s.ratio).toBe(1);
 });
 test('recovers gradually only after a sustained high frame rate',()=>{
  let s=sampleQuality({...initial,ratio:1},60,17,1.35);expect(s.ratio).toBe(1);
  s=sampleQuality(s,60,1,1.35);expect(s.ratio).toBe(1.1);
  for(let i=0;i<80;i++)s=sampleQuality(s,60,1,1.35);expect(s.ratio).toBe(1.35);
 });
 test('invalid frame samples do not corrupt quality state',()=>{expect(sampleQuality(initial,NaN,1,1.5)).toEqual(initial);});
test('prologue budget keeps the full pool and a visible floor',()=>{
  expect(prologueParticleBudget(160*1024,1,'high')).toBe(160*1024);
  expect(prologueParticleBudget(160*1024,.25,'smooth')).toBe(160*1024);
  expect(prologueParticleBudget(160*1024,1,'low')).toBe(80*1024);
  expect(prologueParticleBudget(160*1024,.25,'auto')).toBe(40*1024);
  expect(prologueParticleBudget(160*1024,1,'auto')).toBe(160*1024);
  expect(prologueParticleBudget(64*1024,.25,'auto')).toBe(16*1024);
});
test('particle budget degrades and recovers independently at DPR 1',()=>{
  let s:QualityState={...initial,ratio:1};
  for(let i=0;i<5;i++)s=sampleQuality(s,30,1,1);
  expect(s.ratio).toBe(1); expect(s.particleScale).toBe(.75);
  for(let i=0;i<18;i++)s=sampleQuality(s,60,1,1);
  expect(s.particleScale).toBe(1);
});
test('normal 60fps does not reduce particle scale or capacity',()=>{
  let s=initial;for(let i=0;i<60;i++)s=sampleQuality(s,60,1,1);
  expect(s.particleScale).toBe(1);expect(prologueParticleBudget(160*1024,s.particleScale,'auto')).toBe(160*1024);
});
});
