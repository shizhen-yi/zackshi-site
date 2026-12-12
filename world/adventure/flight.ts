import {MathUtils, Vector3} from 'three';
import {nextObjective} from './navigation';
import {PLACES, terrainHeight, type PlaceId, type Point} from './terrain';

const {clamp, damp, lerp, smootherstep} = MathUtils;
const angle = (a:number) => Math.atan2(Math.sin(a), Math.cos(a));
export const FLIGHT = {radius:46, floor:26, ceiling:48, cruise:35, duration:42, lift:2.6};
export type FlightReadout = {
  phase:'rising'|'flying'|'turning'|'returning'|'landing';
  seconds:number; altitude:number; station?:PlaceId; objective:ReturnType<typeof nextObjective>;
};

// Angles in radians along the open trail at each forecourt. Leave a clear
// camera boom behind the arrival point, including room for the shoulder.
export const STATION_HEADING:Record<PlaceId,number> = {
  virtualpad:4.18, zhiji:6.1, painbomber:6, beacon:0,
};

export function stationApproach(place:Point & {id:PlaceId}) {
  const yaw=STATION_HEADING[place.id];
  const x=place.x+6.5*Math.sin(yaw), z=place.z+6.5*Math.cos(yaw);
  return new Vector3(x,terrainHeight(x,z),z);
}

/** One thermal above the basin. Hold the exact departure point, including its terrain height. */
export class ValleyFlight {
  readonly position:Vector3;
  readonly origin:Vector3;
  time=0;
  bank=0;
  pitch=0;
  speed=0;
  height=0;
  spread=0;
  effort=0;
  yaw:number;
  orbit=0;
  tilt=0;
  turning=false;
  private returning?:{point:Vector3; yaw:number; time:number; approach:number};
  private destination?:{id:PlaceId; point:Vector3};
  private recall=false;
  private vertical=0;

  // A course selected at takeoff stays stable when a different beacon
  // becomes closer. The rider is free to land at either station.
  private readonly objective:FlightReadout['objective'];

  constructor(start:Vector3, readonly initialYaw:number, found:ReadonlySet<string>=new Set()) {
    this.objective=nextObjective(start,found);
    this.position=start.clone();
    this.origin=start.clone();
    this.yaw=initialYaw;
  }

  returnHome() { this.recall=true; }
  get touchdown() { return this.destination?.point ?? this.origin; }
  get landingAt() { return this.destination?.id; }

  private stationInReach() {
    if (this.recall || this.time < FLIGHT.lift) return;
    const {x,z}=this.position;
    return PLACES.find(p=>Math.hypot(x-p.x,z-p.z)<15);
  }

  landAtStation() {
    const place=this.stationInReach();
    if (!place) return;
    this.destination={id:place.id,point:stationApproach(place)};
    this.recall=true;
    return place.id;
  }

  readout():FlightReadout {
    return {
      objective:this.objective, station:this.landingAt??this.stationInReach()?.id,
      phase:this.destination?'landing':this.recall?'returning':this.time<FLIGHT.lift?'rising':this.turning?'turning':'flying',
      seconds:Math.max(0, Math.ceil(FLIGHT.duration-this.time)), altitude:Math.round(this.position.y)
    };
  }

  /** Returns true after touchdown. No simulation clocks or timers advance while paused. */
  step(dt:number, keys:ReadonlySet<string>, dragging:boolean) {
    this.time+=dt;
    const p=this.position, target=this.touchdown, t=this.time, {floor, ceiling, radius, lift}=FLIGHT;
    const rise=smootherstep(t,0,lift);
    if(t>=FLIGHT.duration)this.recall=true;
    if(this.recall && !this.returning && t>=lift) {
      const distance=Math.hypot(p.x-target.x,p.z-target.z);
      this.returning={point:p.clone(),yaw:this.yaw,time:t,approach:Math.max(.6,distance/15)};
    }
    const home=this.returning;
    let turn=0, climb=0, boost=false;
    if(home){
      const age=t-home.time;
      const glide=smootherstep(age,0,home.approach);
      const land=smootherstep(age,home.approach,home.approach+lift);
      p.lerpVectors(home.point,target,glide);
      p.y=lerp(lerp(home.point.y,FLIGHT.cruise,glide),target.y,land);
      const bearing=Math.atan2(home.point.x-target.x,home.point.z-target.z);
      const aim=home.yaw+angle(bearing-home.yaw)*smootherstep(age,0,Math.min(1.9,home.approach))*smootherstep(home.approach,.6,1.8);
      const heading=this.destination?STATION_HEADING[this.destination.id]:this.initialYaw;
      this.yaw=aim+angle(heading-aim)*smootherstep(age,home.approach,home.approach+1.8);
      climb=-Math.sin(land*Math.PI);
      this.height=1-land;
      this.speed=damp(this.speed,0,2,dt);
      this.spread=smootherstep(this.height,.006,.17);
      if(land===1){p.copy(target);return true;}
    }else{
      this.height=rise;
      this.spread=smootherstep(t,.08,1.06);
      if(t<lift){
        p.y=lerp(this.origin.y,FLIGHT.cruise,rise);
        climb=Math.sin(Math.PI*rise);
      }else{
        const held=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
        boost=!!held('ShiftLeft','ShiftRight');
        turn=held('KeyA','ArrowLeft')-held('KeyD','ArrowRight');
        climb=held('KeyW','ArrowUp')-held('KeyS','ArrowDown');
        const r=Math.hypot(p.x,p.z);
        // Follow the inward tangent before reaching the rim, even when flying directly outward.
        const inward=angle(Math.atan2(p.x,p.z)-this.yaw);
        if(r>radius-10 && Math.abs(inward)>1.65)this.turning=true;
        if(r<radius-12 || Math.abs(inward)<.65)this.turning=false;
        if(this.turning)turn=Math.sign(inward);
        this.yaw+=turn*(this.turning?1.34:1.02)*dt;
        this.speed=damp(this.speed,this.turning?6.8:boost?13:7.8-2.1*climb,3,dt);
        p.x-=Math.sin(this.yaw)*this.speed*dt;p.z-=Math.cos(this.yaw)*this.speed*dt;
        const scale=Math.min(1,radius/Math.max(.01,Math.hypot(p.x,p.z)));
        p.x*=scale;p.z*=scale;
        this.vertical=damp(this.vertical,climb*6.4,4,dt);
        p.y=clamp(p.y+dt*this.vertical,floor,ceiling);
        if(p.y===floor||p.y===ceiling)this.vertical=0;
        climb=this.vertical/6.4;
      }
    }
    this.effort=damp(this.effort,t<lift||home||climb>.1?1:boost?.7:.12,3.5,dt);
    this.pitch=damp(this.pitch,climb*.29,4,dt);
    this.bank=damp(this.bank,turn*.49,3.8,dt);
    if(!dragging||home){
      this.orbit=damp(angle(this.orbit),0,1.7,dt);
      this.tilt=damp(this.tilt,0,3,dt);
    }
    return false;
  }
}
