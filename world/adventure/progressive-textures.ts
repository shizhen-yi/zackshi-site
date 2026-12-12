import {Source, Texture, TextureLoader, type LoadingManager} from 'three';
import {loadCompressedWorldMap, type CompressedWorldTextures} from './compressed-world-textures';

export type TextureTier = {source:string;bootstrap:string;sourceBytes:number;bootstrapBytes:number};
export type RegisterTexture = (texture:Texture,url:string)=>void;
export type LoadBootstrapTexture = (url:string,onLoad?:()=>void)=>Texture;
export type TextureDecodeOptions = {flipY:boolean;premultiplyAlpha:boolean};
export type TextureStreamingSnapshot = {
 state:'bootstrap'|'streaming'|'full'|'partial'|'cancelled';
 elapsedMs:number;
 startedAtMs:number|null;
 completed:number;
 total:number;
 receivedBytes:number;
 resources:Array<{url:string;state:'queued'|'loading'|'full'|'failed'|'missing';bytes:number;targets:number;sources:number;decodedWidth:number|null;decodedHeight:number|null;decodedKind:'bitmap'|'image'|'custom'|'compressed'|null;error?:string}>;
};
type StreamImage = HTMLImageElement | ImageBitmap | {width:number;height:number;close?:()=>void};
type LoadImage = typeof loadTextureImage;
type ClosableImage = {close:()=>void};
function closeImage(image:StreamImage) { if('close' in image && typeof image.close==='function') image.close(); }
function imageDimensions(image:unknown) {
 const value=image as {width?:unknown;height?:unknown;naturalWidth?:unknown;naturalHeight?:unknown}|null;
 if(!value)return null;
 const width=typeof value.naturalWidth==='number'&&value.naturalWidth>0?value.naturalWidth:value.width;
 const height=typeof value.naturalHeight==='number'&&value.naturalHeight>0?value.naturalHeight:value.height;
 return typeof width==='number'&&typeof height==='number'&&width>0&&height>0?{width,height}:null;
}
function decodedKind(image:StreamImage): 'bitmap'|'image'|'custom' {
 if(typeof ImageBitmap!=='undefined'&&image instanceof ImageBitmap)return 'bitmap';
 if(typeof HTMLImageElement!=='undefined'&&image instanceof HTMLImageElement)return 'image';
 return 'custom';
}

/** Decode to Bitmap when the group's sampler flags allow it, with an HTML
 * fallback that uses the same Blob and therefore never retries the network. */
export async function loadTextureImage(
 url:string, signal:AbortSignal, onBytes:(bytes:number)=>void,
 decodeOptions?:TextureDecodeOptions, reportChunks=false,
):Promise<StreamImage> {
 const response=await fetch(url,{signal,cache:'force-cache'});
 if(!response.ok)throw new Error(`HTTP ${response.status}`);
 let blob:Blob;
 // Only the diagnostics overlay needs byte updates before an image finishes.
 // Let the browser build the Blob directly on the normal loading path.
 if(reportChunks&&response.body){
  const reader=response.body.getReader(),parts:ArrayBuffer[]=[];let bytes=0;
  while(true){const {done,value}=await reader.read();if(done)break;parts.push(value.slice().buffer as ArrayBuffer);bytes+=value.byteLength;onBytes(bytes);}
  blob=new Blob(parts,{type:response.headers.get('content-type')??'application/octet-stream'});
 }else{blob=await response.blob();onBytes(blob.size);}
 signal.throwIfAborted();
 if(decodeOptions&&typeof createImageBitmap==='function'){
  try{
   const bitmap=await createImageBitmap(blob,{imageOrientation:decodeOptions.flipY?'flipY':'none',premultiplyAlpha:decodeOptions.premultiplyAlpha?'premultiply':'none',colorSpaceConversion:'none'});
   if(signal.aborted){bitmap.close();signal.throwIfAborted();}
   return bitmap;
  }catch(error){
   if(signal.aborted)throw error;
   // Bitmap decode can fail for a valid image/engine combination. Continue
   // with the already fetched Blob instead of issuing a second request.
  }
 }
 signal.throwIfAborted();
 const objectUrl=URL.createObjectURL(blob),image=new Image();
 const abort=()=>{image.src='';};signal.addEventListener('abort',abort,{once:true});
 try{image.src=objectUrl;await image.decode();signal.throwIfAborted();return image;}
 finally{signal.removeEventListener('abort',abort);URL.revokeObjectURL(objectUrl);}
}

/** One immutable geometry world, two texture delivery stages. The startup
 * manager only waits for compact maps; originals stream after ALL startup
 * resources (including the explorer) are ready, so they cannot starve entry. */
export function createProgressiveTextures(
 manager:LoadingManager,tiers:readonly TextureTier[],
 {enabled=true,preferBitmap=true,compressedTextures,loadImage=loadTextureImage,onChange,now=()=>performance.now(),concurrency=2,timeoutMs=45_000}:{enabled?:boolean;preferBitmap?:boolean;compressedTextures?:CompressedWorldTextures;loadImage?:LoadImage;onChange?:(snapshot:TextureStreamingSnapshot)=>void;now?:()=>number;concurrency?:number;timeoutMs?:number}={},
) {
 const byUrl=new Map(tiers.map(tier=>[tier.source,tier]));
 const sources=new Map<Texture['source'],string>(),ownedImages=new Set<ClosableImage>();
 const controllers=new Set<AbortController>();
 const createdAt=now();let startedAt:number|null=null,disposed=false,lastEmit=-Infinity;
 let state:TextureStreamingSnapshot['state']='bootstrap';
 let resources:TextureStreamingSnapshot['resources']=[];
 let running:Promise<TextureStreamingSnapshot>|undefined;
 let promote:(()=>Promise<TextureStreamingSnapshot>)|undefined;
 const snapshot=():TextureStreamingSnapshot=>({state,elapsedMs:Math.round(now()-createdAt),startedAtMs:startedAt,completed:resources.filter(r=>r.state==='full').length,total:resources.length,receivedBytes:resources.reduce((n,r)=>n+r.bytes,0),resources:resources.map(r=>({...r}))});
 const publish=(force=false)=>{if(disposed||!onChange)return;if(force||now()-lastEmit>200){lastEmit=now();onChange(snapshot());}};
 // The manifest contains root-relative, same-origin asset paths only. Do not
 // rewrite external URLs, model files, GLTF wrapper items or embedded images.
 manager.setURLModifier(url=>enabled&&byUrl.has(url)?byUrl.get(url)!.bootstrap:url);
 const register:RegisterTexture=(texture,url)=>{if(byUrl.has(url))sources.set(texture.source,url);};
 const legacyLoader=new TextureLoader(manager);
 const loadBootstrap:LoadBootstrapTexture=(url,onLoad)=>{
  if(!preferBitmap||typeof createImageBitmap!=='function')return legacyLoader.load(url,onLoad);

  // Settle the manager exactly once, including when the world is destroyed
  // while the browser is still decoding the image.
  const texture=new Texture();
  const asset=manager.resolveURL(url);
  const controller=new AbortController();
  controllers.add(controller);
  manager.itemStart(asset);
  const timer=setTimeout(()=>controller.abort(new Error('Bootstrap image timed out')),timeoutMs);
  // The synchronous caller configures flipY and alpha on the returned
  // texture before decode starts. Avoid constructing an HTML image first.
  void Promise.resolve().then(()=>loadImage(asset,controller.signal,()=>{},{
   flipY:texture.flipY,premultiplyAlpha:texture.premultiplyAlpha,
  })).then(image=>{
   if(disposed||controller.signal.aborted){closeImage(image);controller.signal.throwIfAborted();return;}
   if('close' in image&&typeof image.close==='function')ownedImages.add(image as ClosableImage);
   texture.image=image;
   texture.needsUpdate=true;
   onLoad?.();
  }).catch(()=>{if(!disposed)manager.itemError(asset);}).finally(()=>{
   clearTimeout(timer);
   controllers.delete(controller);
   manager.itemEnd(asset);
  });
  return texture;
 };
 const start=(textures:readonly Texture[])=>{
  if(running){
   if(promote&&!compressedTextures?.compact&&!disposed){
    running=running.then(promote);
    promote=undefined;
   }
   return running;
  }
  if(disposed)return Promise.resolve(snapshot());
  const targets=new Map<string,Texture[]>();
  for(const texture of new Set(textures)){
   const url=sources.get(texture.source);
   if(url&&imageDimensions(texture.source.data))targets.set(url,[...(targets.get(url)??[]),texture]);
  }
  // Manifest order keeps near-ground material ahead of distant rock scans.
  // Keep manifest completeness visible even when a caller omitted a live
  // texture. Missing entries are never downloaded, but they must prevent a
  // false `full` result (including the disabled/full-2K baseline).
  resources=tiers.map(tier=>{
   const group=targets.get(tier.source);
   const dimensions=group?imageDimensions(group[0].source.data):null;
   const common={targets:group?.length??0,sources:group?new Set(group.map(texture=>texture.source)).size:0,decodedWidth:!enabled?dimensions?.width??null:null,decodedHeight:!enabled?dimensions?.height??null:null,decodedKind:null as TextureStreamingSnapshot['resources'][number]['decodedKind']};
   return group
    ? {...common,url:tier.source,state:enabled?'queued' as const:'full' as const,bytes:0}
    : {...common,url:tier.source,state:'missing' as const,bytes:0,error:'No live texture registered'};
  });
  startedAt=Math.round(now()-createdAt);
  if(!enabled){state=resources.every(resource=>resource.state==='full')?'full':'partial';publish(true);running=Promise.resolve(snapshot());return running;}
  state='streaming';publish(true);let cursor=0;
  const worker=async()=>{
   while(!disposed&&cursor<resources.length){
    const resource=resources[cursor++];
    if(resource.state!=='queued')continue;
    const controller=new AbortController();controllers.add(controller);
    const timer=setTimeout(()=>controller.abort(new Error('Texture upgrade timed out')),timeoutMs);
    resource.state='loading';publish(true);
    try{
     const group=targets.get(resource.url)!;
     const first=group[0];
     const decodeOptions=preferBitmap&&group.every(texture=>texture.flipY===first.flipY&&texture.premultiplyAlpha===first.premultiplyAlpha)
      ? {flipY:first.flipY,premultiplyAlpha:first.premultiplyAlpha}
      : undefined;
     const onBytes = (bytes:number) => {if(!disposed){resource.bytes=bytes;publish();}};
     const gpuMap = compressedTextures ? await loadCompressedWorldMap(resource.url,controller.signal,onBytes,compressedTextures) : undefined;
     // Keep the resident compressed texture if the higher tier is unavailable.
     if(resource.decodedKind==='compressed'&&!gpuMap){resource.state='full';continue;}
     const image = gpuMap ? {width:gpuMap.width,height:gpuMap.height} : await loadImage(resource.url,controller.signal,onBytes,decodeOptions,Boolean(onChange));
     // A custom loader may resolve after its signal was aborted. Do not let a
     // timed-out result replace the bootstrap Source after the worker moved on.
     if(disposed){closeImage(image);return;}
     if(controller.signal.aborted){
      closeImage(image);
      resource.state='failed';resource.error='Texture upgrade aborted';
      continue;
     }
     // Three allocates immutable texStorage from the first image dimensions.
     // Reusing that Source for a larger upgrade makes the later texSubImage2D
     // write overflow the bootstrap allocation. Give every old Source a fresh
     // Source object so WebGLTextures creates a new allocation, while keeping
     // clones that shared a Source together.
     const replacements=new Map<Texture['source'],Source<unknown>>();
     for(const texture of group){
      if(!replacements.has(texture.source))replacements.set(texture.source,new Source(image));
     }
     for(const texture of group){
      const previous=texture.source.data as StreamImage|null;
      if(previous&&'close' in previous&&typeof previous.close==='function')ownedImages.add(previous as ClosableImage);
      texture.dispose();
      texture.source=replacements.get(texture.source)!;
      if(gpuMap)Object.assign(texture,{isCompressedTexture:true,format:gpuMap.format,mipmaps:gpuMap.mipmaps,flipY:false,generateMipmaps:false});
     }
     if('close' in image&&typeof image.close==='function')ownedImages.add(image as ClosableImage);
     for(const texture of group)texture.needsUpdate=true;
     const decodedWidth='naturalWidth' in image?image.naturalWidth:image.width;
     const decodedHeight='naturalHeight' in image?image.naturalHeight:image.height;
     resource.decodedWidth=Number.isFinite(decodedWidth)?decodedWidth:null;
     resource.decodedHeight=Number.isFinite(decodedHeight)?decodedHeight:null;
     resource.decodedKind=gpuMap?'compressed':decodedKind(image);
     resource.state='full';
    }catch(error){
     if(!disposed){resource.state='failed';resource.error=error instanceof Error?error.message:'Texture upgrade failed';}
    }finally{clearTimeout(timer);controllers.delete(controller);publish(true);}
   }
  };
  const run=()=>Promise.all(Array.from({length:Math.max(1,Math.min(4,concurrency))},worker)).then(()=>{
   if(!disposed){state=resources.every(r=>r.state==='full')?'full':'partial';publish(true);}
   return snapshot();
  });
  if(compressedTextures?.compact)promote=async()=>{
   if(disposed)return snapshot();
   for(const r of resources)if(r.decodedKind==='compressed'&&r.decodedWidth===1024)r.state='queued';
   cursor=0;state='streaming';
   return run();
  };
  return running=run();
 };
 return {register,loadBootstrap,start,snapshot,dispose(){
  if(disposed)return;disposed=true;state='cancelled';
  for(const controller of controllers)controller.abort();controllers.clear();
  for(const image of ownedImages)image.close();ownedImages.clear();sources.clear();
 }};
}
