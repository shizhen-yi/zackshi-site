import type {GroundView} from '../state/progress';
import type {WordmarkBuffers} from './wordmark';
import type {PlaceId} from './terrain';
import type {QualityMode} from './quality';
import type {ProloguePhase} from './prologue';
export type OpeningPointer = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
export type AdventureFrame={x:number;z:number;heading:number;nearest:PlaceId|null;journey:PlaceId|null;distance:number;moving:boolean;mode:'title'|'prologue'|'explore'|'finale';fps:number};
export type FlightStatus = import('./flight').FlightReadout | 'loading' | null;
export interface AdventureOptions {
 resumeLookout?:boolean;
 onGroundView?:(view:GroundView)=>void;
 onFlight?:(state:FlightStatus)=>void;
  /** The entry UI is opaque while the engine is waiting in title mode. */
  coveredTitle?: boolean;
 wordmark?: Promise<WordmarkBuffers | undefined>;
 openingTypeface?: Promise<ArrayBuffer>;
 initialQuality?:QualityMode;
 finaleSeen?:boolean;
 firstReplyReceived?:boolean;
 takeEntryAudio?:()=>Promise<AudioContext | null> | null;
 locale:string;found:string[];onReady:()=>void;onNameReady?:()=>void;onNameError?:(message:string)=>void;onLoading:(value:number)=>void;
 onFrame:(frame:AdventureFrame)=>void;onDiscover:(id:Exclude<PlaceId,'beacon'>)=>void;
 onInteract:(id:PlaceId)=>void;onSecret:(text:string)=>void;onFatal:(message:string)=>void;onFinale:()=>void;
 onPrologue?:(phase:ProloguePhase,amount:number)=>void;onPrologueShortBurst?:(count:number)=>void;onPrologueComplete?:()=>void;
 onIntroPreviewExit?:()=>void;
 onSignal?:(source:'arch'|'wayfinder')=>void;
 onBeaconRelay?:(connected:number)=>void;
}
export type InstrumentReading =
 | {id:"painbomber";seconds:number|null}
 | {id:"zhiji";hour:9|15|null}
 | {id:"virtualpad";ray:number;dragon:number;gate:number};
export interface AdventureControls {
 previewInstrument:(input:InstrumentReading)=>void;
 toggleFlight:(guided?:boolean)=>void;
 setDiscoveries:(ids:readonly string[],finaleSeen?:boolean,firstReplyReceived?:boolean)=>void;
 start:(view?:GroundView)=>void;showTitle:()=>void;move:(x:number,y:number)=>void;look:(x:number,y:number)=>void;
 inspectStation:(id:Exclude<PlaceId,'beacon'>|null,viewFraction?:number)=>void;rotateInspection:(radians:number)=>void;
 setRunning:(value:boolean)=>void;jump:()=>void;scan:()=>void;interact:()=>void;
 travel:(id:PlaceId)=>void;setPaused:(value:boolean)=>void;setMuted:(value:boolean)=>void;
 setQuality:(mode:QualityMode)=>void;restart:()=>void;testContextLoss:()=>void;
 startDebugRecording:()=>Promise<boolean>;stopDebugRecording:()=>Promise<Blob|null>;isDebugRecording:()=>boolean;
 resetCamera:()=>void;finish:()=>void;dispose:()=>void;
 primeAudio:()=>void;atlasTick:(source?:'entry')=>void;
 startPrologue:(spaceHeld?:boolean,pointer?:OpeningPointer|null)=>void;skipPrologue:()=>void;
}
