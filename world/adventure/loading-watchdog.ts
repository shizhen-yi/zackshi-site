import type {LoadingManager} from 'three';

/** Loading may exceed the idle deadline while actual resource work advances.
 * A separate total limit still bounds downloads that only trickle forever. */
export function createLoadingWatchdog(
 onTimeout:(reason:'stalled'|'limit')=>void,
 {idleMs=25_000,totalMs=60_000,now=()=>performance.now()}={},
) {
 const started=now(),values=new Map<string,number>();
 let lastProgress=started,closed=false,timer:ReturnType<typeof setTimeout>;
 const schedule=()=>{timer=setTimeout(check,Math.max(0,Math.min(started+totalMs,lastProgress+idleMs)-now()));};
 const close=()=>{if(closed)return;closed=true;clearTimeout(timer);};
 function check(){
  if(closed)return;
  const time=now();
  if(time>=started+totalMs){close();onTimeout('limit');}
  else if(time>=lastProgress+idleMs){close();onTimeout('stalled');}
  else schedule();
 }
 const progress=(key:string,value:number)=>{
  if(closed||!Number.isFinite(value)||value<=(values.get(key)??0))return;
  values.set(key,value);lastProgress=now();clearTimeout(timer);schedule();
 };
 schedule();
 return {
  progress,
  close,
  attach(manager:LoadingManager,key:string){
   const previous=manager.onProgress;
   manager.onProgress=(url,loaded,total)=>{
    // itemEnd includes successfully applied fallbacks. Resolved resource work
    // advances loading even when a nonessential texture could not be fetched.
    progress(key,loaded);previous?.(url,loaded,total);
   };
  },
 };
}
