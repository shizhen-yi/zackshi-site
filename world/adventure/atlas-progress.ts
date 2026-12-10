export const TAU=Math.PI*2;
const wrap=(value:number)=>Math.atan2(Math.sin(value),Math.cos(value));

export type AtlasCircleProgress={last:number;total:number};

/** Keyboard direction must survive an empty arc longer than half a circle. */
export const advanceAtlasCircleProgress=(progress:AtlasCircleProgress,next:number,direction?:1|-1):AtlasCircleProgress=>{
  let delta=wrap(next-progress.last);
  if(direction===1&&delta<0)delta+=TAU;
  if(direction===-1&&delta>0)delta-=TAU;
  return {last:next,total:progress.total+delta};
};
