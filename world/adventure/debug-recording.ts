export type DebugRecordingHandle = {
 mimeType: string;
 captureFrame: () => void;
 stop: () => Promise<Blob | null>;
 cancel: () => void;
};

const MIME_TYPES = [
 'video/webm;codecs=vp9,opus',
 'video/webm;codecs=vp8,opus',
 'video/webm',
 'video/mp4',
];

/**
 * Captures only the adventure canvas and the supplied Web Audio stream.
 * It never calls getUserMedia/getDisplayMedia and therefore cannot capture
 * the user's screen, microphone, or camera.
 */
export function recordingCanvasSize(width:number,height:number,maxWidth=1920,maxHeight=1080){
 const sourceWidth=Math.max(2,Math.floor(width));
 const sourceHeight=Math.max(2,Math.floor(height));
 const scale=Math.min(1,maxWidth/sourceWidth,maxHeight/sourceHeight);
 let outputWidth=Math.max(2,Math.floor(sourceWidth*scale));
 let outputHeight=Math.max(2,Math.floor(sourceHeight*scale));
 outputWidth-=outputWidth%2;outputHeight-=outputHeight%2;
 return {width:Math.max(2,outputWidth),height:Math.max(2,outputHeight)};
}

export function createDebugRecording(canvas: HTMLCanvasElement, audioStream: MediaStream,
 visiblePixels:()=>{width:number;height:number}=()=>canvas): DebugRecordingHandle {
 const captureStream=HTMLCanvasElement.prototype.captureStream;
 if(typeof captureStream!=='function')throw new Error('Canvas recording is unavailable in this browser.');
 if(typeof MediaRecorder==='undefined')throw new Error('MediaRecorder is unavailable in this browser.');
 const mimeType=MIME_TYPES.find(type=>MediaRecorder.isTypeSupported(type));
 if(!mimeType)throw new Error('No supported video/audio recording format was found.');
 const source=visiblePixels();
 const size=recordingCanvasSize(source.width||canvas.clientWidth,source.height||canvas.clientHeight);
 const recordingCanvas=document.createElement('canvas');
 recordingCanvas.width=size.width;recordingCanvas.height=size.height;
 const recordingContext=recordingCanvas.getContext('2d');
 if(!recordingContext)throw new Error('A 2D recording surface is unavailable.');
 const videoStream=captureStream.call(recordingCanvas,60);
 let stream:MediaStream;
 try{stream=new MediaStream([...videoStream.getVideoTracks(),...audioStream.getAudioTracks()]);}catch(error){videoStream.getTracks().forEach(track=>track.stop());throw error;}
 const chunks:Blob[]=[];
 let discard=false,settled=false;
 let resolveStop:(blob:Blob|null)=>void=()=>{};
 const result=new Promise<Blob|null>(resolve=>{resolveStop=resolve;});
 // The audio tracks belong to the shared world mixer, not this recording.
 // Only the capture canvas tracks are owned here; stopping the MediaStream
 // wrapper would otherwise also mute the live world audio after recording.
 const cleanup=()=>{videoStream.getTracks().forEach(track=>track.stop());};
 let recorder: MediaRecorder;
 try{recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:10_000_000,audioBitsPerSecond:192_000});}catch(error){cleanup();throw error;}
 const settle=(blob:Blob|null)=>{if(settled)return;settled=true;cleanup();resolveStop(blob);};
 recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
 recorder.onerror=()=>settle(null);
 recorder.onstop=()=>settle(discard||chunks.length===0?null:new Blob(chunks,{type:mimeType}));
 try{recorder.start(1000);}catch(error){cleanup();throw error;}
 const captureFrame=()=>{
  const {width,height}=visiblePixels();
  if(settled||discard||width<1||height<1)return;
  const scale=Math.min(recordingCanvas.width/width,recordingCanvas.height/height);
  const drawWidth=width*scale,drawHeight=height*scale;
  const x=(recordingCanvas.width-drawWidth)/2,y=(recordingCanvas.height-drawHeight)/2;
  recordingContext.fillStyle='#000';recordingContext.fillRect(0,0,recordingCanvas.width,recordingCanvas.height);
  recordingContext.drawImage(canvas,0,0,width,height,x,y,drawWidth,drawHeight);
 };
 return {mimeType,captureFrame,stop:()=>{if(recorder.state!=='inactive')recorder.stop();return result;},cancel:()=>{discard=true;if(recorder.state!=='inactive')recorder.stop();else settle(null);}};
}
