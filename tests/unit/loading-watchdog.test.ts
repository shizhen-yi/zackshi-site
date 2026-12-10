import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {LoadingManager} from 'three';
import {createLoadingWatchdog} from '../../world/adventure/loading-watchdog';

describe('loading watchdog',()=>{
 beforeEach(()=>vi.useFakeTimers());
 afterEach(()=>vi.useRealTimers());
 const start=(timeout=vi.fn())=>({timeout,watch:createLoadingWatchdog(timeout,{now:()=>Date.now()})});

 it('allows a slow load to continue beyond 25 seconds while resources complete',()=>{
  const {watch,timeout}=start();
  vi.advanceTimersByTime(18_000);watch.progress('world',1);
  vi.advanceTimersByTime(18_000);watch.progress('world',2);
  vi.advanceTimersByTime(10_000);expect(timeout).not.toHaveBeenCalled();
  watch.close();vi.advanceTimersByTime(100_000);expect(timeout).not.toHaveBeenCalled();
 });
 it('rejects a stall 25 seconds after the last real progress, ignoring repeated estimates',()=>{
  const {watch,timeout}=start();
  vi.advanceTimersByTime(18_000);watch.progress('hero-bytes',100);
  vi.advanceTimersByTime(20_000);
  for(const value of [100,99,0,NaN,Infinity])watch.progress('hero-bytes',value);
  vi.advanceTimersByTime(4_999);expect(timeout).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);expect(timeout).toHaveBeenCalledExactlyOnceWith('stalled');
  watch.progress('hero-bytes',200);vi.advanceTimersByTime(60_000);expect(timeout).toHaveBeenCalledOnce();
 });
 it('bounds even continuously progressing downloads at 60 seconds',()=>{
  const {watch,timeout}=start();
  for(let i=1;i<6;i++){vi.advanceTimersByTime(10_000);watch.progress('hero-bytes',i);}
  vi.advanceTimersByTime(10_000);expect(timeout).toHaveBeenCalledExactlyOnceWith('limit');
 });
 it('preserves manager progress and completion, including optional-resource fallback',()=>{
  const {watch,timeout}=start(),progress=vi.fn(),complete=vi.fn(),manager=new LoadingManager(complete,progress);
  watch.attach(manager,'world');manager.itemStart('/optional.jpg');manager.itemStart('/scene.bin');
  vi.advanceTimersByTime(20_000);manager.itemError('/optional.jpg');manager.itemEnd('/optional.jpg');
  vi.advanceTimersByTime(20_000);expect(timeout).not.toHaveBeenCalled();
  manager.itemEnd('/scene.bin');expect(progress).toHaveBeenCalledTimes(2);expect(complete).toHaveBeenCalledOnce();
  watch.close();expect(vi.getTimerCount()).toBe(0);
 });
 it('does not let repeated completion counts reset the idle clock',()=>{
  const {watch,timeout}=start(),manager=new LoadingManager();watch.attach(manager,'world');
  manager.onProgress('/one.jpg',1,2);vi.advanceTimersByTime(20_000);manager.onProgress('/one.jpg',1,5);
  vi.advanceTimersByTime(5_000);expect(timeout).toHaveBeenCalledExactlyOnceWith('stalled');
 });
 it('cleans up on early disposal without allowing callbacks to restart timers',()=>{
  const {watch,timeout}=start();watch.close();watch.close();watch.progress('world',1);
  vi.advanceTimersByTime(100_000);expect(timeout).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
 });
});
