import {MathUtils, Vector3} from 'three';
import {FLIGHT, LOOKOUT, nextObjective} from './navigation';
import {PLACES, terrainHeight, type PlaceId, type Point} from './terrain';

const {clamp, damp, lerp, smootherstep} = MathUtils;
const angle = (a:number) => Math.atan2(Math.sin(a), Math.cos(a));
export {FLIGHT} from './navigation';
export type FlightReadout = {
  phase:'calling'|'perched'|'rising'|'flying'|'turning'|'returning'|'landing';
  seconds:number; altitude:number; station?:PlaceId; objective:ReturnType<typeof nextObjective>;
  canLandOnBridge:boolean; fromLookout:boolean; guided:boolean;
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

// At tree height the rim is circular. Above the canopy its northern half
// becomes an ellipse, long enough to cross the hanging bridge.
export function flightBoundaryAt(x:number,z:number,height:number) {
  const {radius,outerRadius,northRadius,cruise,ceiling}=FLIGHT;
  const width=lerp(radius,outerRadius,smootherstep(height,cruise,ceiling));
  if(z>=0)return width;
  const depth=lerp(width,northRadius,smootherstep(height,62,ceiling));
  return Math.hypot(x,z)/Math.hypot(x/width,z/depth);
}

// The rider meets the saddle before the first power stroke.
export const TAKEOFF={push:.2,seat:.78,saddleY:.368};

export class ValleyFlight {
  readonly position:Vector3;
  readonly origin:Vector3;
  time=0;
  approach=1;
  waiting=false;
  guided=false;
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
  private overlook?:Vector3;
  get landingOnBridge(){return !!this.overlook;}
  private returning?:{point:Vector3; yaw:number; time:number; approach:number};
  private destination?:{id:PlaceId; point:Vector3};
  private recall=false;
  private vertical=0;
  private bridgeLaunchClear:boolean;
  private readonly home?:Vector3;

  // A course selected at takeoff stays stable when a different beacon
  // becomes closer. The rider is free to land at either station.
  private readonly objective:FlightReadout['objective'];

  constructor(start:Vector3, readonly initialYaw:number, found:ReadonlySet<string>=new Set(), home?:Vector3) {
    this.objective=nextObjective(start,found);
    this.position=start.clone();
    this.origin=start.clone();
    this.yaw=initialYaw;
    this.home=home?.clone();
    this.bridgeLaunchClear=Math.hypot(start.x-LOOKOUT.x,start.z-LOOKOUT.z)>LOOKOUT.range;
  }

  summon() { this.waiting=true;this.approach=0; }

  mount(guided=false) {
    if(!this.waiting||this.approach<1)return false;
    this.guided=guided&&!this.home;
    this.waiting=false;
    return true;
  }

  get vault() { return clamp((this.time-TAKEOFF.push)/(TAKEOFF.seat-TAKEOFF.push),0,1); }
  get seated() { return this.returning ? this.spread : smootherstep(this.vault,0,1); }

  returnHome() { if(!this.waiting){this.guided=false;this.recall=true;} }
  get touchdown() { return this.destination?.point ?? this.overlook ?? this.home ?? this.origin; }
  get landingAt() { return this.destination?.id; }

  private stationInReach() {
    if (this.guided || this.recall || this.time < FLIGHT.lift) return;
    const {x,z}=this.position;
    return PLACES.find(p=>Math.hypot(x-p.x,z-p.z)<FLIGHT.landingRange);
  }

  landAtStation() {
    const place=this.stationInReach();
    if (!place) return;
    this.destination={id:place.id,point:stationApproach(place)};
    this.recall=true;
    return place.id;
  }

  get canLandOnBridge() {
    const dx=this.position.x-LOOKOUT.x,dz=this.position.z-LOOKOUT.z;
    return this.bridgeLaunchClear&&!this.landingOnBridge&&!this.recall&&!this.returning&&Math.hypot(dx,dz)<LOOKOUT.range;
  }

  landOnBridge() {
    if(!this.canLandOnBridge)return false;
    this.guided=false;
    this.overlook=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
    this.recall=true;
    return true;
  }

  readout():FlightReadout {
    return {
      guided:this.guided, objective:this.objective, station:this.landingAt??this.stationInReach()?.id,
      canLandOnBridge:this.canLandOnBridge, fromLookout:!!this.home,
      phase:this.waiting?(this.approach<1?'calling':'perched'):this.destination||this.landingOnBridge?'landing':this.recall?'returning':this.time<FLIGHT.lift?'rising':this.turning?'turning':'flying',
      seconds:Math.max(0, Math.ceil(FLIGHT.duration-this.time)), altitude:Math.round(this.position.y)
    };
  }

  /** Returns true after touchdown. No simulation clocks or timers advance while paused. */
  step(dt:number, keys:ReadonlySet<string>, dragging:boolean) {
    if(this.waiting){
      this.approach=Math.min(1,this.approach+dt/1.5);
      return false;
    }
    this.time+=dt;
    const p=this.position, target=this.touchdown, t=this.time, {floor, ceiling, lift}=FLIGHT;
    if(!this.bridgeLaunchClear&&Math.hypot(p.x-LOOKOUT.x,p.z-LOOKOUT.z)>LOOKOUT.range)this.bridgeLaunchClear=true;
    const rise=smootherstep(t,TAKEOFF.seat,lift);
    if(t>=FLIGHT.duration)this.returnHome();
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
      // Stay above the hanging gardens until the return path clears the ridge.
      const clearance=smootherstep(-p.z,50,110);
      p.y=lerp(lerp(home.point.y,FLIGHT.cruise,glide*(1-clearance)),target.y,land);
      const bearing=Math.atan2(home.point.x-target.x,home.point.z-target.z);
      const aim=home.yaw+angle(bearing-home.yaw)*smootherstep(age,0,Math.min(1.9,home.approach))*smootherstep(home.approach,.6,1.8);
      const heading=this.landingOnBridge?Math.PI:this.destination?STATION_HEADING[this.destination.id]:this.initialYaw;
      this.yaw=aim+angle(heading-aim)*smootherstep(age,home.approach,home.approach+1.8);
      climb=-Math.sin(land*Math.PI);
      this.height=1-land;
      this.speed=damp(this.speed,0,2,dt);
      this.spread=smootherstep(this.height,.006,.17);
      if(land===1){p.copy(target);return true;}
    }else{
      this.height=rise;
      this.spread=smootherstep(t,TAKEOFF.seat,1.46);
      if(t<lift){
        // A bridge launch starts on the authored upper shelf; never dip back
        // through the shelf while climbing into the open northern air.
        p.y=lerp(this.origin.y,this.home?ceiling:FLIGHT.cruise,rise);
        climb=Math.sin(Math.PI*rise);
      }else{
        const held=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
        boost=!!held('ShiftLeft','ShiftRight');
        turn=held('KeyA','ArrowLeft')-held('KeyD','ArrowRight');
        climb=held('KeyW','ArrowUp')-held('KeyS','ArrowDown');
        const r=Math.hypot(p.x,p.z), boundary=flightBoundaryAt(p.x,p.z,p.y);
        // Keep the same climbing envelope and time budget as free flight.
        // Slow down to turn onto course and gain height before the northern rim.
        if(turn||climb||this.canLandOnBridge)this.guided=false;
        let pace=boost?13:7.8-2.1*climb;
        if(this.guided){
          const bearing=angle(Math.atan2(p.x-LOOKOUT.x,p.z-LOOKOUT.z)-this.yaw);
          turn=clamp(bearing*2,-1,1);
          climb=1;
          boost=true;
          pace=clamp(boundary-r-3,0,13)*Math.max(0,Math.cos(bearing));
        }
        // Follow the inward tangent before reaching the rim, even when flying directly outward.
        const inward=angle(Math.atan2(p.x,p.z)-this.yaw);
        if(!this.guided&&r>boundary-10 && Math.abs(inward)>1.65)this.turning=true;
        if(r<boundary-12 || Math.abs(inward)<.65)this.turning=false;
        if(this.turning)turn=Math.sign(inward);
        this.yaw+=turn*(this.turning?1.34:1.02)*dt;
        this.speed=damp(this.speed,this.turning?6.8:pace,3,dt);
        p.x-=Math.sin(this.yaw)*this.speed*dt;p.z-=Math.cos(this.yaw)*this.speed*dt;
        this.vertical=damp(this.vertical,climb*6.4,4,dt);
        const proposedY=clamp(p.y+dt*this.vertical,floor,ceiling);
        // Level off at the edge instead of dragging a diving rider back to the basin.
        if(proposedY<p.y && r>flightBoundaryAt(p.x,p.z,proposedY))this.vertical=0;
        else p.y=proposedY;
        if(p.y===floor||p.y===ceiling)this.vertical=0;
        const safeRadius=flightBoundaryAt(p.x,p.z,p.y), distance=Math.hypot(p.x,p.z);
        if(distance>safeRadius){
          const scale=safeRadius/Math.max(.01,distance);
          p.x*=scale;p.z*=scale;
          this.turning=true;
        }
        climb=this.vertical/6.4;
      }
    }
    const effort=t<lift||home||climb>.1?1:boost?.7:.12;
    this.effort=damp(this.effort,t<TAKEOFF.seat?0:effort,3.5,dt);
    this.pitch=damp(this.pitch,climb*.29,4,dt);
    this.bank=damp(this.bank,turn*.49,3.8,dt);
    if(!dragging||home){
      this.orbit=damp(angle(this.orbit),0,1.7,dt);
      this.tilt=damp(this.tilt,0,3,dt);
    }
    return false;
  }
}
