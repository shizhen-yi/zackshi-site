import {afterEach,describe,expect,it,vi} from 'vitest';
import {createDebugRecording,recordingCanvasSize} from '../../world/adventure/debug-recording';

type FakeTrack={kind:string;stop:ReturnType<typeof vi.fn>};

const originals={
 canvas:globalThis.HTMLCanvasElement,
 document:globalThis.document,
 mediaStream:globalThis.MediaStream,
 mediaRecorder:globalThis.MediaRecorder,
};

function installFakes({recorderThrows=false}={}){
 const draws:unknown[][]=[];
 const videoTrack={kind:'video',stop:vi.fn()};
 const audioTrack={kind:'audio',stop:vi.fn()};
 const context={fillStyle:'',fillRect:vi.fn(),drawImage:vi.fn((...args:unknown[])=>draws.push(args))};
 class FakeCanvas {width=1600;height=900;clientWidth=1600;clientHeight=900;getContext(){return context;}captureStream(){return {getTracks:()=>[videoTrack],getVideoTracks:()=>[videoTrack]};}}
 class FakeStream {constructor(public tracks:FakeTrack[]){}getTracks(){return this.tracks;}getVideoTracks(){return this.tracks.filter(track=>track.kind==='video');}getAudioTracks(){return this.tracks.filter(track=>track.kind==='audio');}}
 class FakeRecorder {
  static isTypeSupported=()=>true;state:'inactive'|'recording'='inactive';ondataavailable=()=>{};onerror=()=>{};onstop=()=>{};
  constructor(){if(recorderThrows)throw new Error('recorder constructor failed');}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.onstop();}
 }
 vi.stubGlobal('HTMLCanvasElement',FakeCanvas);
 vi.stubGlobal('document',{createElement:()=>new FakeCanvas()});
 vi.stubGlobal('MediaStream',FakeStream);
 vi.stubGlobal('MediaRecorder',FakeRecorder);
 return {canvas:new FakeCanvas(),audio:new FakeStream([audioTrack]),draws,videoTrack,audioTrack};
}

afterEach(()=>{
 vi.unstubAllGlobals();
 void originals;
});

describe('debug recording fixed source',()=>{
 it('keeps a bounded even output size',()=>{
  expect(recordingCanvasSize(2401,1201)).toEqual({width:1920,height:960});
  expect(recordingCanvasSize(1601,901)).toEqual({width:1600,height:900});
 });

 it('letterboxes resized source frames into one fixed recording canvas',()=>{
  const f=installFakes();
  const handle=createDebugRecording(f.canvas as unknown as HTMLCanvasElement,f.audio as unknown as MediaStream);
  handle.captureFrame();
  f.canvas.width=2400;f.canvas.height=1200;handle.captureFrame();
  expect(f.draws).toHaveLength(2);
  expect(f.draws[1]).toEqual([f.canvas,0,0,2400,1200,0,50,1600,800]);
  handle.cancel();
  expect(f.videoTrack.stop).toHaveBeenCalledOnce();
  expect(f.audioTrack.stop).not.toHaveBeenCalled();
 });

 it('cleans the owned video track when MediaRecorder construction fails',()=>{
  const f=installFakes({recorderThrows:true});
  expect(()=>createDebugRecording(f.canvas as unknown as HTMLCanvasElement,f.audio as unknown as MediaStream)).toThrow('recorder constructor failed');
  expect(f.videoTrack.stop).toHaveBeenCalledOnce();
  expect(f.audioTrack.stop).not.toHaveBeenCalled();
 });
});
