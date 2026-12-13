import {MathUtils, Vector3} from 'three';
import {FLIGHT, LOOKOUT, facesSkyGardens, nextObjective} from './navigation';
import {PLACES, terrainHeight, type PlaceId, type Point} from './terrain';

const {clamp, damp, lerp, smootherstep} = MathUtils;
const angle = (a:number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnBuffer = 10;
const returnTurnRate = 1.75;
export {FLIGHT} from './navigation';
export type FlightReadout = {
  phase:'calling'|'perched'|'rising'|'flying'|'turning'|'returning'|'landing';
  seconds:number; altitude:number; rimAhead:boolean; station?:PlaceId; objective:ReturnType<typeof nextObjective>;
  canLandOnBridge:boolean; canRejoin:boolean; fromLookout:boolean; guided:boolean; toStation:boolean;
};

// Angles in radians along the open trail at each forecourt. Leave a clear
// camera boom behind the arrival point, including room for the shoulder.
export const STATION_HEADING:Record<PlaceId,number> = {
  virtualpad:4.18, zhiji:6.1, painbomber:6, beacon:0,
};

export function stationApproach(place:Point & {id:PlaceId}, groundHeight:typeof terrainHeight) {
  const yaw=STATION_HEADING[place.id];
  const x=place.x+6.5*Math.sin(yaw), z=place.z+6.5*Math.cos(yaw);
  return new Vector3(x,groundHeight(x,z),z);
}

// At tree height the rim is circular. Above the canopy its northern half
// becomes an ellipse, long enough to cross the hanging bridge.
function flightRim(x:number,z:number,height:number) {
  const {radius,outerRadius,northRadius,cruise,ceiling}=FLIGHT;
  const width=lerp(radius,outerRadius,smootherstep(height,cruise,ceiling));
  // Preserve the approach to the bridge. The final stretch opens only
  // once the rider is above the lookout and its surrounding trees.
  const reach=lerp(155,northRadius,smootherstep(height,80,ceiling));
  const depth=z>=0?width:lerp(width,reach,smootherstep(height,62,ceiling));
  // The shortest way off an elliptical rim follows its normal, which need
  // not point at the centre of the valley along the northern flanks.
  return {
    width, radius:depth===width?width:Math.hypot(x,z)/Math.hypot(x/width,z/depth),
    inward:Math.atan2(x,z*(width/depth)**2),
  };
}

export function flightBoundaryAt(x:number,z:number,height:number) {
  return flightRim(x,z,height).radius;
}

// The rider meets the saddle before the first power stroke.
export const TAKEOFF={push:.2,seat:.78,saddleY:.368};

export class ValleyFlight {
  readonly position:Vector3;
  readonly origin:Vector3;
  time=0;
  approach=1;
  waiting=false;
  guide?:'lookout'|'rejoin'|'station';
  get guided() { return !!this.guide; }
  bank=0;
  pitch=0;
  speed=0;
  height=0;
  spread=0;
  dismount=0;
  effort=0;
  private drive=0;
  yaw:number;
  orbit=0;
  tilt=0;
  zoom=0;
  chase=0;
  turning=false;
  private overlook?:Vector3;
  get fromLookout(){return !!this.home;}
  get landingOnBridge(){return !!this.overlook;}
  private returning?:ReturnType<ValleyFlight['planReturn']>;
  private destination?:{id:PlaceId; point:Vector3};
  private recall=false;
  private vertical=0;
  private bridgeLaunchClear:boolean;
  private readonly home?:Vector3;

  // Passing a different station never changes the selected bearing.
  private objective:FlightReadout['objective'];

  constructor(start:Vector3, private readonly returnYaw:number, found:ReadonlySet<string>=new Set(), home?:Vector3, private readonly groundHeight=terrainHeight) {
    this.objective=nextObjective(start,found);
    this.position=start.clone();
    this.origin=start.clone();
    this.yaw=home?Math.PI:returnYaw;
    this.home=home?.clone();
    this.bridgeLaunchClear=Math.hypot(start.x-LOOKOUT.x,start.z-LOOKOUT.z)>LOOKOUT.range;
  }

  summon(heading=this.yaw) {
    if(this.fromLookout)this.yaw=facesSkyGardens(heading)?0:Math.PI;
    this.waiting=true;this.approach=0;
  }

  mount(guided=false) {
    if(!this.waiting||this.approach<1)return false;
    this.guide=guided?(this.home?'station':'lookout'):undefined;
    this.zoom=0;
    this.waiting=false;
    return true;
  }

  flyTo(place:FlightReadout['objective']) {
    if(this.waiting||this.recall)return false;
    this.objective=place;
    this.guide='station';
    this.turning=false;
    return true;
  }

  get vault() { return clamp((this.time-TAKEOFF.push)/(TAKEOFF.seat-TAKEOFF.push),0,1); }
  get seated() { return this.returning ? 1-smootherstep(this.dismount,.02,.41) : smootherstep(this.vault,0,1); }

  returnHome() { if(!this.waiting){this.guide=undefined;this.recall=true;} }
  get touchdown() { return this.destination?.point ?? this.overlook ?? this.home ?? this.origin; }
  get landingAt() { return this.destination?.id; }

  private stationInReach() {
    if (this.guide==='lookout' || this.recall || this.time < FLIGHT.lift) return;
    const {x,z}=this.position;
    const close=(p:Point)=>Math.hypot(x-p.x,z-p.z)<FLIGHT.landingRange;
    if(this.guide==='station')return close(this.objective)?this.objective:undefined;
    return PLACES.find(close);
  }

  landAtStation() {
    const place=this.stationInReach();
    if (!place) return;
    this.guide=undefined;
    this.destination={id:place.id,point:stationApproach(place,this.groundHeight)};
    this.recall=true;
    return place.id;
  }

  private get bridgeDistance() {
    return Math.hypot(this.position.x-LOOKOUT.x,this.position.z-LOOKOUT.z);
  }

  get canLandOnBridge() {
    return this.guide!=='station'&&this.bridgeLaunchClear&&!this.recall&&this.bridgeDistance<LOOKOUT.range;
  }

  // Reserve time for the turn, the crossing and a second chance to press E.
  get canRejoin() {
    return this.time<FLIGHT.duration-10 && this.position.z<LOOKOUT.z && this.bridgeLaunchClear
      && !this.waiting && !this.recall && !this.guided && !this.canLandOnBridge;
  }

  rejoinLookout() {
    if(!this.canRejoin)return false;
    this.guide='rejoin';
    this.turning=false;
    return true;
  }

  landOnBridge() {
    if(!this.canLandOnBridge)return false;
    this.guide=undefined;
    this.overlook=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
    this.recall=true;
    return true;
  }

  // Look two seconds along the current course. A rising rider can clear a
  // ridge that would turn them back at their present altitude.
  private approachingRim() {
    if(this.time<FLIGHT.lift||this.recall||this.guided||this.turning)return false;
    const p=this.position,dx=this.speed*Math.sin(this.yaw),dz=this.speed*Math.cos(this.yaw);
    for(let t=2;t>=0;t-=.5){
      const x=p.x-t*dx,z=p.z-t*dz;
      const rim=flightRim(x,z,p.y+t*this.vertical);
      // A little tolerance for the changing radius between samples.
      if(Math.hypot(x,z)>rim.radius-turnBuffer-.5&&Math.abs(angle(rim.inward-this.yaw))>1.6)return true;
    }
    return false;
  }

  readout():FlightReadout {
    return {
      guided:this.guided, toStation:this.guide==='station', objective:this.objective, station:this.landingAt??this.stationInReach()?.id,
      canLandOnBridge:this.canLandOnBridge, canRejoin:this.canRejoin, fromLookout:this.fromLookout, rimAhead:this.approachingRim(),
      phase:this.waiting?(this.approach<1?'calling':'perched'):this.destination||this.landingOnBridge?'landing':this.recall?'returning':this.time<FLIGHT.lift?'rising':this.turning?'turning':'flying',
      seconds:Math.max(0, Math.ceil(FLIGHT.duration-this.time)), altitude:Math.round(this.position.y)
    };
  }

  // Turn onto the tangent before gliding. Leave the whole turn inside
  // the flying area, including on the narrow side of the northern ellipse.
  private planReturn(target:Vector3) {
    const {position:p,yaw}=this;
    const range=Math.hypot(target.x-p.x,target.z-p.z);
    const rim=flightRim(p.x,p.z,p.y);
    const room=rim.width*(1-Math.hypot(p.x,p.z)/rim.radius);
    const bearing=range>0?Math.atan2(p.x-target.x,p.z-target.z):yaw;
    const delta=angle(bearing-yaw);
    const radius=Math.sign(delta)*Math.max(0,Math.min(4.5,range*.22,room*.5));
    const point=p.clone();
    point.x-=radius*Math.cos(yaw);
    point.z+=radius*Math.sin(yaw);
    const dx=point.x-target.x,dz=point.z-target.z;
    const tangent=radius?Math.atan2(dx,dz)+Math.asin(radius/Math.hypot(dx,dz)):bearing;
    const sweep=delta+angle(tangent-bearing);
    const course=yaw+sweep;
    point.x+=radius*Math.cos(course);
    point.z-=radius*Math.sin(course);
    const run=Math.hypot(point.x-target.x,point.z-target.z);
    const approach=Math.max(.6,Math.hypot(run,this.landingOnBridge?0:p.y-FLIGHT.cruise)/15);
    const bend=Math.abs(sweep)/returnTurnRate;
    const heading=this.landingOnBridge?Math.PI:this.destination?STATION_HEADING[this.destination.id]:this.returnYaw;
    const entry=Math.min(1,returnTurnRate*Math.abs(radius)*approach/Math.max(.01,run));
    return {time:this.time,yaw,point,radius,course,bend,approach,heading,entry,altitude:p.y};
  }

  // Let the dragon turn across the frame instead of spinning the chase
  // camera all the way round and back again at touchdown.
  get viewYaw(){
    const h=this.returning;
    return h?h.yaw+angle(h.heading-h.yaw)*smootherstep(this.time-h.time,0,h.bend+h.approach+1.35):this.yaw;
  }

  /** Returns true after touchdown. No simulation clocks or timers advance while paused. */
  step(dt:number, keys:ReadonlySet<string>, dragging:boolean) {
    if(this.waiting){
      this.approach=Math.min(1,this.approach+dt/1.5);
      return false;
    }
    this.time+=dt;
    const p=this.position, t=this.time, {floor, ceiling, lift}=FLIGHT;
    if(!this.bridgeLaunchClear&&Math.hypot(p.x-LOOKOUT.x,p.z-LOOKOUT.z)>LOOKOUT.range)this.bridgeLaunchClear=true;
    const rise=smootherstep(t,TAKEOFF.seat,lift);
    if(t>=FLIGHT.duration)this.returnHome();
    if(this.guide==='station')this.landAtStation();
    const target=this.touchdown;
    if(this.recall&&!this.returning&&t>=lift)this.returning=this.planReturn(target);
    const home=this.returning;
    // Frame the dial before the landing prompt. Restore the chosen zoom
    // on the far side and pull back for every approach to the ground.
    const zoom=t<lift||home||!this.zoom?0:this.zoom*smootherstep(this.bridgeDistance,LOOKOUT.range,LOOKOUT.range*2.2);
    this.chase=damp(this.chase,zoom,4.8,dt);
    let turn=0, climb=0, boost=false;
    if(home){
      const age=t-home.time-home.bend;
      const u=clamp(age/home.approach,0,1);
      // Match the tangent speed at the end of the turn and brake to a hover.
      const glide=u*u*(3-2*u)+home.entry*u*(1-u)**2;
      const land=smootherstep(age,home.approach,home.approach+lift);
      p.lerpVectors(home.point,target,glide);
      if(age<0){
        turn=Math.sign(home.course-home.yaw);
        this.yaw=home.course+returnTurnRate*turn*age;
        p.x+=home.radius*(Math.cos(this.yaw)-Math.cos(home.course));
        p.z-=home.radius*(Math.sin(this.yaw)-Math.sin(home.course));
      }else{
        this.yaw=home.course+angle(home.heading-home.course)*smootherstep(age,home.approach,home.approach+1.8);
      }
      // Hold above the high shelf until the return fits inside the
      // lower flight boundary. Ease down from the actual approach height.
      const clearance=smootherstep(-p.z,50,110);
      const desired=lerp(home.point.y,FLIGHT.cruise,glide*(1-clearance));
      const next=Math.max(desired,home.altitude-18*dt);
      if(this.landingOnBridge)home.altitude=lerp(home.point.y,ceiling,glide);
      else if(!land&&Math.hypot(p.x,p.z)<=flightBoundaryAt(p.x,p.z,next))home.altitude=next;
      p.y=lerp(home.altitude,target.y,this.landingOnBridge?land**1.7:land);
      climb=-Math.sin(land*Math.PI);
      this.height=1-land;
      this.speed=damp(this.speed,0,2,dt);
      // One last wingbeat to clear the landing as the rider vaults off.
      this.dismount=clamp((age-home.approach-lift+1.05)/1.05,0,1);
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
        const r=Math.hypot(p.x,p.z), rim=flightRim(p.x,p.z,p.y);
        // Stay on course across the outer edge on a second pass. A glancing
        // approach would otherwise leave only a fraction of a second to land.
        const reached=this.guide==='rejoin'?this.bridgeDistance<LOOKOUT.range/2:this.canLandOnBridge;
        if(turn||climb||reached)this.guide=undefined;
        let pace=boost?13:7.8-2.1*climb;
        if(this.guided){
          const inbound=this.guide==='station';
          const goal=inbound?this.objective:LOOKOUT;
          const bearing=angle(Math.atan2(p.x-goal.x,p.z-goal.z)-this.yaw);
          turn=clamp(bearing*2,-1,1);
          // Hold above the northern shelf before descending to the valley.
          const altitude=lerp(FLIGHT.cruise,ceiling,smootherstep(-p.z,40,110));
          climb=inbound?clamp((altitude-p.y)/6.4,-1,1):1;
          boost=true;
          // On the outbound leg wait for the rim to open. On the second
          // pass bank in the space available, then accelerate toward the dial.
          const room=Math.max(0,rim.radius-r-3);
          pace=(this.guide==='lookout'?Math.min(13,room):13)*Math.max(0,Math.cos(bearing));
          if(this.guide==='rejoin')pace=Math.max(pace,Math.min(6.8,room));
        }
        // Follow the inward tangent before reaching the rim, even when flying directly outward.
        const inward=angle(rim.inward-this.yaw);
        if(!this.guided&&r>rim.radius-turnBuffer && Math.abs(inward)>1.65)this.turning=true;
        if(r<rim.radius-turnBuffer-2 || Math.abs(inward)<(turn?1.4:.65))this.turning=false;
        // Head-on, either bank is safe. Respect the rider's choice until
        // committed to a side, then release steering as soon as it is safe.
        if(this.turning&&!this.guided&&(!turn||Math.abs(inward)<2.7))turn=Math.sign(inward);
        this.yaw+=turn*(this.turning?1.34:1.02)*dt;
        this.speed=damp(this.speed,this.turning?6.8:pace,3,dt);
        const x=p.x-Math.sin(this.yaw)*this.speed*dt,z=p.z-Math.cos(this.yaw)*this.speed*dt;
        this.vertical=damp(this.vertical,climb*6.4,4,dt);
        const proposedY=clamp(p.y+dt*this.vertical,floor,ceiling);
        // Level off at the edge instead of dragging a diving rider back to the basin.
        if(proposedY<p.y && r>flightBoundaryAt(p.x,p.z,proposedY))this.vertical=0;
        else p.y=proposedY;
        if(p.y===floor||p.y===ceiling)this.vertical=0;
        const safeRadius=flightBoundaryAt(x,z,p.y), distance=Math.hypot(x,z);
        if(distance<=safeRadius){p.x=x;p.z=z;}
        else if(this.guide==='rejoin'){
          // At the rim finish banking in place instead of sliding backwards along the ellipse.
          this.speed=0;
        }else{
          const scale=safeRadius/distance;
          p.x=x*scale;p.z=z*scale;
          this.turning=true;
        }
        climb=this.vertical/6.4;
      }
    }
    const effort=t<lift||home||climb>.1?1:boost?.7:.12;
    // Build and release power over the stroke. Preserve saddle velocity
    // when a key changes the target halfway through a beat.
    this.drive=damp(this.drive,t<TAKEOFF.seat?0:effort,6.5,dt);
    this.effort=damp(this.effort,this.drive,6.5,dt);
    this.pitch=damp(this.pitch,climb*.29,4,dt);
    this.bank=damp(this.bank,turn*.49,3.8,dt);
    if(!dragging||home){
      this.orbit=damp(angle(this.orbit),0,1.7,dt);
      this.tilt=damp(this.tilt,0,3,dt);
    }
    return false;
  }
}
