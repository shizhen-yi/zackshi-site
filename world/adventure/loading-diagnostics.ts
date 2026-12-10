import type {LoadingManager} from 'three';

type Resource = {group:string;url:string;started:number;ended:number|null;failed:boolean};
type Event = {at:number;stage:string};
export type LoadingSnapshot = {elapsedMs:number;stage:string;resources:Resource[];events:Event[]};

/** Debug-only lifecycle evidence. Duplicate GLTF URL items represent separate
 * download/parse work and must remain distinct until both itemEnd calls arrive. */
export function createLoadingDiagnostics(emit:(snapshot:LoadingSnapshot)=>void,now=()=>performance.now()) {
 const start=now(),resources:Resource[]=[],events:Event[]=[];
 let stage='initializing',closed=false;
 const elapsed=()=>Math.round((now()-start)*10)/10;
 const snapshot=():LoadingSnapshot=>({elapsedMs:elapsed(),stage,resources:resources.map(item=>({...item})),events:events.map(item=>({...item}))});
 const publish=()=>{if(!closed)emit(snapshot());};
 const safeUrl=(url:string)=>url.startsWith('data:')?'embedded:data':url.startsWith('blob:')?'embedded:blob':url.split('?')[0];
 return {
  snapshot,
  mark(value:string){if(closed)return;stage=value;events.push({at:elapsed(),stage});publish();},
  attach(manager:LoadingManager,group:string){
   const itemStart=manager.itemStart.bind(manager),itemEnd=manager.itemEnd.bind(manager),itemError=manager.itemError.bind(manager);
   const active=new Map<string,Resource[]>();
   manager.itemStart=url=>{
    if(!closed){const item:Resource={group,url:safeUrl(url),started:elapsed(),ended:null,failed:false};resources.push(item);active.set(url,[...(active.get(url)??[]),item]);publish();}
    itemStart(url);
   };
   manager.itemError=url=>{if(!closed){const item=active.get(url)?.[0];if(item)item.failed=true;publish();}itemError(url);};
   manager.itemEnd=url=>{if(!closed){const item=active.get(url)?.shift();if(item)item.ended=elapsed();publish();}itemEnd(url);};
  },
  close(){closed=true;},
 };
}
