export type AtlasInertiaState = {angle:number;velocity:number;dragging:boolean};
export type AtlasInertiaController = {
  readonly state:AtlasInertiaState;
  begin(pointerAngle:number,time?:number):void;
  move(pointerAngle:number,time?:number):number;
  end(time?:number):void;
  step(dt:number,snapAngle?:number):{angle:number;delta:number;settled:boolean};
  cancel():void;
  setReducedMotion(value:boolean):void;
};

export const wrapAtlasAngle=(value:number)=>Math.atan2(Math.sin(value),Math.cos(value));
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

/** Small, deterministic inertial controller for the atlas pointer. It never
 * counts or emits a circle gesture; callers own that gesture while dragging. */
export function createAtlasInertia(initialAngle:number,reducedMotion=false):AtlasInertiaController {
  const state:AtlasInertiaState={angle:initialAngle,velocity:0,dragging:false};
  let lastPointer=initialAngle,lastTime=0,reduced=reducedMotion;
  const now=()=>typeof performance!=="undefined"?performance.now():0;
  return {
    state,
    begin(pointerAngle,time=now()){state.dragging=true;state.velocity=0;lastPointer=pointerAngle;lastTime=time;},
    move(pointerAngle,time=now()){
      const delta=wrapAtlasAngle(pointerAngle-lastPointer);lastPointer=pointerAngle;
      const elapsed=Math.max(.001,time-lastTime);lastTime=time;state.angle+=delta;
      state.velocity=clamp(delta/(elapsed/1000),-12,12);return delta;
    },
    end(time=now()){const held=Math.max(0,(time-lastTime)/1000);state.dragging=false;if(reduced)state.velocity=0;else{state.velocity*=Math.exp(-14*Math.min(held,.5));if(held>.35)state.velocity=0;}},
    step(dt,snapAngle){
      const safeDt=clamp(Number.isFinite(dt)?dt:0,0,.05);const before=state.angle;
      if(state.dragging||safeDt===0)return {angle:state.angle,delta:0,settled:false};
      if(reduced){if(snapAngle!==undefined)state.angle+=wrapAtlasAngle(snapAngle-state.angle);state.velocity=0;return {angle:state.angle,delta:state.angle-before,settled:true};}
      const speed=Math.abs(state.velocity);
      state.angle+=state.velocity*safeDt;state.velocity*=Math.exp(-8*safeDt);
      // Once the pointer is no longer moving quickly, always converge to the
      // nearest mark. Do not gate this on distance: a release between marks
      // must settle rather than leaving a forever-running RAF loop.
      if(snapAngle!==undefined&&speed<2.8){
        const remaining=wrapAtlasAngle(snapAngle-state.angle);state.angle+=remaining*(1-Math.exp(-12*safeDt));
        const finalRemaining=wrapAtlasAngle(snapAngle-state.angle);
        if(Math.abs(finalRemaining)<.002&&Math.abs(state.velocity)<.03){state.angle+=finalRemaining;state.velocity=0;return {angle:state.angle,delta:state.angle-before,settled:true};}
      }
      const settled=Math.abs(state.velocity)<.025&&(snapAngle===undefined||Math.abs(wrapAtlasAngle(snapAngle-state.angle))<.002);
      if(settled){if(snapAngle!==undefined)state.angle+=wrapAtlasAngle(snapAngle-state.angle);state.velocity=0;}
      return {angle:state.angle,delta:state.angle-before,settled};
    },
    cancel(){state.dragging=false;state.velocity=0;},
    setReducedMotion(value){reduced=value;if(value)state.velocity=0;},
  };
}
