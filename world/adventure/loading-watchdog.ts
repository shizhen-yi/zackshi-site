import type {LoadingManager} from 'three';

/** Loading may exceed the idle deadline while actual resource work advances.
 * A separate total limit still bounds downloads that only trickle forever. */
export function createLoadingWatchdog(
 onTimeout:(reason:'stalled'|'limit')=>void,
 {idleMs=25_000,totalMs=60_000,now=()=>performance.now()}={},
) {
 // Animation frames stop in a background tab. Count only time the page
 // could actually spend preparing the world, including across tab switches.
 let hiddenAt:number|undefined,backgroundMs=0;
 const activeTime=()=>(hiddenAt??now())-backgroundMs;
 const started=activeTime(),values=new Map<string,number>();
 let lastProgress=started,closed=false,timer:ReturnType<typeof setTimeout>;
 const schedule=()=>{timer=setTimeout(check,Math.max(0,Math.min(started+totalMs,lastProgress+idleMs)-activeTime()));};
 const close=()=>{if(closed)return;closed=true;clearTimeout(timer);};
 function check(){
  if(closed||hiddenAt!==undefined)return;
  const time=activeTime();
  if(time>=started+totalMs){close();onTimeout('limit');}
  else if(time>=lastProgress+idleMs){close();onTimeout('stalled');}
  else schedule();
 }
 const progress=(key:string,value:number)=>{
  if(closed||!Number.isFinite(value)||value<=(values.get(key)??0))return;
  // An earlier check will reschedule itself if this pushed the deadline out.
  values.set(key,value);lastProgress=activeTime();
 };
 schedule();
 return {
  progress,
  close,
  setHidden(hidden:boolean){
   if(closed)return;
   if(hidden&&hiddenAt===undefined){
    hiddenAt=now();clearTimeout(timer);
   }else if(!hidden&&hiddenAt!==undefined){
    backgroundMs+=now()-hiddenAt;hiddenAt=undefined;schedule();
   }
  },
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
