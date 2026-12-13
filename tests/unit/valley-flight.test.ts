import {describe, expect, it} from 'vitest';
import {DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Vector4} from 'three';
import {buildSkyGardenSurfaces, crags} from '../../world/adventure/sky-gardens';
import {VALLEY_SUN_POSITION} from '../../world/adventure/prologue-sky';
import {flightBoundaryAt, FLIGHT, STATION_HEADING, TAKEOFF, ValleyFlight} from '../../world/adventure/flight';
import {LOOKOUT} from '../../world/adventure/navigation';
import {createSkyLookout} from '../../world/adventure/sky-lookout';
import {PLACES, terrainHeight} from '../../world/adventure/terrain';

const empty = new Set<string>();
const hold = (...keys: string[]) => new Set(keys);

function advance(flight: ValleyFlight, seconds: number, keys: ReadonlySet<string> = empty, dt = 1 / 30) {
  let elapsed = 0;
  while (elapsed < seconds) {
    const step = Math.min(dt, seconds - elapsed);
    flight.step(step, keys, false);
    elapsed += step;
  }
}

describe('ValleyFlight', () => {
  it('keeps the core of each cloud shadow under real rock along the valley sunlight',()=>{
    const {group,clouds}=createSkyLookout();
    group.updateMatrixWorld();
    expect(clouds.getWorldPosition(new Vector3()).length()).toBeCloseTo(0);
    const islands:Vector4[]=clouds.material.uniforms.islands.value;
    expect(islands).toHaveLength(crags.length);
    const rock=new Mesh(buildSkyGardenSurfaces().cliffs,new MeshBasicMaterial({side:DoubleSide}));
    const sun=new Vector3(...VALLEY_SUN_POSITION).normalize();
    const side=new Vector3(-sun.z,0,sun.x).normalize();
    const ray=new Raycaster();
    for(const {x,y,z,w} of islands)for(const height of [23,33,43]){
      if(height>=y)continue;
      const centre=new Vector3(x,y,z).addScaledVector(sun,(height-y)/sun.y);
      for(const offset of [-.42,0,.42]){
        ray.set(centre.clone().addScaledVector(side,offset*w),sun);
        expect(ray.intersectObject(rock).length).toBeGreaterThan(0);
      }
    }
  });

  it.each([[0,20,0],[0,-42,0],[0,42,Math.PI],[42,0,-Math.PI/2],[-42,0,Math.PI/2]])(
    'guides a launch at (%i, %i) to the lookout from yaw %f without landing for the rider', (x,z,yaw) => {
      const ride=new ValleyFlight(new Vector3(x,terrainHeight(x,z),z),yaw);
      ride.summon();
      advance(ride,1.6);
      expect(ride.mount(true)).toBe(true);
      while (!ride.canLandOnBridge && ride.time < FLIGHT.duration) {
        expect(ride.readout().station).toBeUndefined();
        ride.step(.05,empty,false);
        const p=ride.position;
        expect(Math.hypot(p.x,p.z)).toBeLessThan(flightBoundaryAt(p.x,p.z,p.y));
      }
      expect(ride.canLandOnBridge).toBe(true);
      expect(ride.position.y).toBeGreaterThan(LOOKOUT.y);
      advance(ride,4);
      expect(ride.guided).toBe(false);
      expect(ride.landingOnBridge).toBe(false);
      expect(ride.landOnBridge()).toBe(true);
      expect(ride.touchdown.toArray()).toEqual([LOOKOUT.x,LOOKOUT.y,LOOKOUT.z]);
    });

  it('opens the chase view over the dial and restores the chosen distance after passing it',()=>{
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    ride.summon();
    advance(ride,2);
    ride.zoom=1;
    ride.mount(true);
    advance(ride,4);
    expect(ride.chase).toBe(0);
    ride.zoom=1;
    advance(ride,3);
    expect(ride.chase).toBeGreaterThan(.99);
    for(let i=0;i<300&&!ride.canLandOnBridge;i++)ride.step(1/30,empty,false);
    expect(ride.canLandOnBridge).toBe(true);
    expect(ride.chase).toBeLessThan(.07);
    advance(ride,9);
    expect(ride.chase).toBeGreaterThan(.95);
    ride.returnHome();
    advance(ride,1);
    expect(ride.chase).toBeLessThan(.02);
  });

  it('lets a rider leave the guided course without resetting time or the return point', () => {
    const start=new Vector3(0,0,20);
    const ride=new ValleyFlight(start,0);
    ride.summon();
    advance(ride,2);
    ride.mount(true);
    advance(ride,4);
    expect(ride.readout().guided).toBe(true);
    advance(ride,.7,hold('ArrowRight'));
    advance(ride,.3);
    expect(ride.readout().guided).toBe(false);
    expect(ride.yaw).toBeLessThan(-.5);
    expect(ride.time).toBeCloseTo(5);
    ride.returnHome();
    advance(ride,8);
    expect(ride.position).toEqual(start);
  });

  it.each(PLACES)('can commit to a landing at $id after takeoff', place => {
    const origin=new Vector3(place.x,1,place.z+8);
    const ride=new ValleyFlight(origin,.52);
    expect(ride.landAtStation()).toBeUndefined();
    advance(ride,FLIGHT.lift+.2);
    expect(ride.readout().station).toBe(place.id);
    expect(ride.landAtStation()).toBe(place.id);
    expect(ride.readout().phase).toBe('landing');
    ride.returnHome();
    expect(ride.landAtStation()).toBeUndefined();
    advance(ride,5);
    const {x,y,z}=ride.position;
    expect(Math.hypot(x-place.x,z-place.z)).toBeCloseTo(6.5);
    expect(y).toBe(terrainHeight(x,z));
    expect(Math.atan2(x-place.x,z-place.z)).toBeCloseTo(ride.yaw);
    expect(ride.origin).toEqual(origin);
    expect(Math.cos(ride.yaw-STATION_HEADING[place.id])).toBeCloseTo(1);
  });

  it('sets the touchdown on the walking surface at the actual dismount point', () => {
    const place=PLACES.find(p=>p.id==='virtualpad')!;
    const ground=(x:number,z:number)=>x*.01+z*.02;
    const ride=new ValleyFlight(new Vector3(place.x,1,place.z+8),.52,empty,undefined,ground);
    advance(ride,FLIGHT.lift+.2);
    expect(ride.landAtStation()).toBe(place.id);
    const {x,z}=ride.touchdown;
    expect(ride.touchdown.y).toBe(ground(x,z));
    advance(ride,5);
    expect(ride.position).toEqual(ride.touchdown);
  });

  it('ignores a landing outside the station radius and during a recall', () => {
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    advance(ride,FLIGHT.lift+.2);
    expect(ride.landAtStation()).toBeUndefined();
    advance(ride,6);
    expect(ride.readout().station).toBe('beacon');
    expect(ride.readout().objective.id).toBe('virtualpad');
    ride.returnHome();
    expect(ride.landAtStation()).toBeUndefined();
    expect(ride.touchdown).toEqual(ride.origin);
  });

  it('sets the course from saved discoveries and unlocks the return beacon last', () => {
    const start=new Vector3(0,0,20), found=new Set(['virtualpad']);
    const flight=new ValleyFlight(start,0,found);
    expect(flight.readout().objective.id).toBe('painbomber');
    found.add('painbomber');found.add('zhiji');
    expect(flight.readout().objective.id).toBe('painbomber');
    expect(new ValleyFlight(start,0,found).readout().objective.id).toBe('beacon');
  });

  const order=['zhiji','painbomber','virtualpad','beacon'];
  it.each(order)('guides the next trip from the dial to %s',id=>{
    const start=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
    const found=new Set(order.slice(0,order.indexOf(id)));
    const ride=new ValleyFlight(start,Math.PI,found,new Vector3(0,0,20));
    ride.summon();advance(ride,1.6);
    expect(ride.mount(true)).toBe(true);
    expect(ride.readout()).toMatchObject({guided:true,toStation:true,fromLookout:true,objective:{id}});
    const deck=createSkyLookout(),target=ride.readout().objective;
    deck.aim(target);
    const needle=deck.group.getObjectByName('LookoutNeedle')!;
    const centre=needle.getWorldPosition(new Vector3());
    const bearing=new Vector3(target.x-centre.x,0,target.z-centre.z).normalize();
    expect(needle.getWorldDirection(new Vector3()).dot(bearing)).toBeCloseTo(1,6);
    let landed=false;
    while(ride.time<FLIGHT.duration&&!landed)landed=ride.step(1/30,empty,false);
    expect(landed).toBe(true);
    expect(ride.landingAt).toBe(id);
    expect(ride.position).toEqual(ride.touchdown);
  });

  it('keeps the valley return point when taking over from the lookout guide',()=>{
    const home=new Vector3(0,0,20);
    const ride=new ValleyFlight(new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z),Math.PI,empty,home);
    ride.summon();advance(ride,1.6);ride.mount(true);
    advance(ride,FLIGHT.lift+.5);
    expect(ride.readout().toStation).toBe(true);
    advance(ride,.05,hold('KeyD'));
    expect(ride.guided).toBe(false);
    ride.returnHome();
    let landed=false;
    while(ride.time<FLIGHT.duration&&!landed)landed=ride.step(1/30,empty,false);
    expect(landed).toBe(true);
    expect(ride.position).toEqual(home);
    expect(ride.landingAt).toBeUndefined();
  });

  it.each(PLACES)('redirects a lookout tour to $id without losing altitude or passing through home', place => {
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    ride.summon();
    expect(ride.flyTo(place)).toBe(false);
    advance(ride,2); ride.mount(true);
    advance(ride,12);
    const before=ride.position.clone(), seconds=ride.readout().seconds;
    expect(before.z).toBeLessThan(-85);
    expect(ride.flyTo(place)).toBe(true);
    expect(ride.position).toEqual(before);
    expect(ride.readout()).toMatchObject({guided:true,toStation:true,objective:place,seconds});
    let done=false;
    for(let i=0;i<900&&!done;i++){
      const previous=ride.position.clone();
      done=ride.step(1/30,empty,false);
      expect(ride.position.distanceTo(previous)).toBeLessThan(1);
      if(!ride.landingAt)expect(ride.position.y).toBeGreaterThanOrEqual(FLIGHT.floor);
    }
    expect(done).toBe(true);
    expect(ride.landingAt).toBe(place.id);
    expect(ride.position.distanceTo(ride.touchdown)).toBe(0);
    expect(ride.flyTo(PLACES[0])).toBe(false);
  });

  it('allows a pilot to change course, take over and return without extending the flight', () => {
    const origin=new Vector3(0,0,20);
    const ride=new ValleyFlight(origin,0);
    advance(ride,5);
    ride.flyTo(PLACES[0]); advance(ride,.5);
    ride.flyTo(PLACES[1]); advance(ride,.5);
    expect(ride.readout().objective).toBe(PLACES[1]);
    advance(ride,.05,hold('KeyD'));
    expect(ride.guided).toBe(false);
    expect(ride.readout().seconds).toBe(FLIGHT.duration-6);
    ride.flyTo(PLACES[0]);ride.returnHome();
    expect(ride.flyTo(PLACES[2])).toBe(false);
    advance(ride,10);
    expect(ride.position).toEqual(origin);
    expect(ride.landingAt).toBeUndefined();
    const late=new ValleyFlight(origin,0);
    late.time=FLIGHT.duration-.05;
    late.flyTo(PLACES[1]);advance(late,.2);
    expect(late.readout().phase).toBe('returning');
    expect(late.touchdown).toEqual(origin);
  });

  it('trades speed for altitude and lets a sprint outpace a dive', () => {
    function speedAfter(...keys: string[]) {
      const flight = new ValleyFlight(new Vector3(0, 1, 0), 0);
      advance(flight, FLIGHT.lift);
      advance(flight, 1, hold(...keys));
      return flight.speed;
    }
    const cruise = speedAfter();
    const dive = speedAfter('KeyS');
    expect(speedAfter('KeyW')).toBeLessThan(cruise);
    expect(dive).toBeGreaterThan(cruise);
    expect(speedAfter('ShiftLeft')).toBeGreaterThan(dive);
  });

  it('keeps a long-press sprint inside the thermal radius', () => {
    // Start just inside the rim and point outward so the clamp is exercised
    // without relying on an arbitrary amount of simulation time.
    const flight = new ValleyFlight(new Vector3(FLIGHT.radius - .1, FLIGHT.floor, 0), -Math.PI / 2);
    advance(flight, FLIGHT.lift + .2);
    let maximumRadius = 0;
    for (let frame = 0; frame < 180; frame += 1) {
      flight.step(1 / 30, hold('ShiftLeft'), false);
      maximumRadius = Math.max(maximumRadius, Math.hypot(flight.position.x, flight.position.z));
    }
    expect(maximumRadius).toBeLessThanOrEqual(FLIGHT.radius + 1e-7);
    expect(maximumRadius).toBeGreaterThan(FLIGHT.radius - .01);
  });

  it('keeps the hillside within the east and west limits during a climb', () => {
    const flight = new ValleyFlight(new Vector3(FLIGHT.radius - .1, FLIGHT.floor + 1, 0), -Math.PI / 2);
    advance(flight, FLIGHT.lift + .2);
    let maximumRadius = 0;
    for (let frame = 0; frame < 360; frame += 1) {
      flight.step(1 / 30, hold('ShiftLeft', 'KeyW'), false);
      const {x,y,z}=flight.position;
      expect(Math.hypot(x,z)).toBeLessThanOrEqual(flightBoundaryAt(x,z,y)+1e-7);
      maximumRadius = Math.max(maximumRadius, Math.abs(x));
    }
    expect(flight.position.y).toBeGreaterThan(FLIGHT.floor + 8);
    expect(maximumRadius).toBeGreaterThan(FLIGHT.radius + 8);
    expect(maximumRadius).toBeLessThanOrEqual(FLIGHT.outerRadius + 1e-7);
    expect(flightBoundaryAt(1,0,FLIGHT.floor)).toBeCloseTo(FLIGHT.radius);
    expect(flightBoundaryAt(1,0,FLIGHT.ceiling)).toBeCloseTo(FLIGHT.outerRadius);
  });

  it('reaches the north bridge through the high wind lane and returns home', () => {
    const origin = new Vector3(0, FLIGHT.cruise, 20);
    const flight = new ValleyFlight(origin, 0);
    advance(flight, 15, hold("ShiftLeft","KeyW"));
    expect(flight.position.z).toBeLessThan(-120);
    expect(flight.position.y).toBeGreaterThan(78);
    expect(flightBoundaryAt(0, -125, flight.position.y)).toBeGreaterThan(125);
    for(let frame=0;frame<120;frame++){
      const last=flight.position.clone();
      flight.step(1/60,hold('KeyS','KeyA','ShiftLeft'),false);
      expect(flight.position.distanceTo(last)).toBeLessThan(.32);
      if(flight.position.z < -110)expect(flight.position.y).toBeGreaterThan(72);
    }
    flight.returnHome();
    let landed = false;
    for (let frame = 0; frame < 900; frame += 1) {
      landed = flight.step(1 / 60, empty, false);
      if (landed) break;
    }
    expect(landed).toBe(true);
    expect(flight.position).toEqual(origin);
  });

  it('warns beyond Twin Falls, banks over the clouds and still accepts a station course', () => {
    const flight=new ValleyFlight(new Vector3(0,0,20),0);
    const climb=hold('KeyW','ShiftLeft');
    advance(flight,15,climb);
    expect(flight.readout()).toMatchObject({canLandOnBridge:true,rimAhead:false});
    advance(flight,1.1,climb);
    expect(flight.readout()).toMatchObject({canLandOnBridge:false,rimAhead:true,phase:'flying'});
    advance(flight,1.5,climb);
    expect(flight.readout().rimAhead).toBe(true);
    advance(flight,1.4,climb);
    expect(flight.readout()).toMatchObject({phase:'turning',rimAhead:false});
    expect(flight.position.z).toBeLessThan(-180);
    expect(flight.position.z).toBeGreaterThan(-FLIGHT.northRadius);
    const destination=PLACES[0];
    expect(flight.flyTo(destination)).toBe(true);
    expect(flight.readout()).toMatchObject({guided:true,rimAhead:false,seconds:23});
    while(flight.time<FLIGHT.duration&&!flight.step(1/30,empty,false)){
      if(flight.position.z<-110)expect(flight.position.y).toBeGreaterThan(LOOKOUT.y);
    }
    expect(flight.landingAt).toBe(destination.id);
    expect(flight.position).toEqual(flight.touchdown);
  });

  it.each([['KeyA',-1],['KeyD',1]] as const)('respects %s at the start of a head-on rim turn', (key,side) => {
    const flight=new ValleyFlight(new Vector3(0,0,20),0);
    advance(flight,18,hold('KeyW','ShiftLeft'));
    expect(flight.turning).toBe(true);
    advance(flight,1.6,hold(key,'ShiftLeft'));
    expect(flight.position.x*side).toBeGreaterThan(4);
    expect(flight.turning).toBe(false);
    flight.returnHome();
    expect(flight.readout().rimAhead).toBe(false);
  });

  it.each([[0,-161,0,92],[-30,-125,9,81],[-60,-122,2,88],[0,-185,0,92]])(
    'brings the rider back over Twin Falls from (%i,%i) without spending the landing window on a tangent', (x,z,heading,y) => {
      const ride=new ValleyFlight(new Vector3(0,0,20),heading*Math.PI/6);
      expect(ride.rejoinLookout()).toBe(false);
      ride.position.set(x,y,z);ride.speed=13;ride.time=18;
      expect(ride.readout().canRejoin).toBe(true);
      expect(ride.rejoinLookout()).toBe(true);
      expect(ride.readout()).toMatchObject({guided:true,canRejoin:false,seconds:24});
      while(!ride.canLandOnBridge&&ride.time<26){
        const previous=ride.position.clone();
        ride.step(.05,empty,false);
        const p=ride.position,delta=p.clone().sub(previous);
        expect(delta.x*Math.sin(ride.yaw)+delta.z*Math.cos(ride.yaw)).toBeLessThan(1e-6);
        expect(Math.hypot(p.x,p.z)).toBeLessThanOrEqual(flightBoundaryAt(p.x,p.z,p.y)+1e-6);
      }
      expect(ride.canLandOnBridge).toBe(true);
      advance(ride,4);
      expect(ride.guided).toBe(false);
      expect(ride.landOnBridge()).toBe(true);
      expect(ride.rejoinLookout()).toBe(false);
      expect(ride.touchdown.toArray()).toEqual([LOOKOUT.x,LOOKOUT.y,LOOKOUT.z]);
    });

  it('keeps the previous position inside the rim when a dive turns into a second pass', () => {
    const ride=new ValleyFlight(new Vector3(0,.1,20),-.3);
    const climb=hold('KeyW','ShiftLeft'), dive=hold('KeyS','ShiftLeft');
    for(let i=0;i<1889;i++)ride.step(1/120,ride.position.z<-126?dive:climb,false);
    expect(ride.rejoinLookout()).toBe(true);
    for(let i=0;i<120;i++){
      ride.step(1/120,empty,false);
      const {x,y,z}=ride.position;
      expect(Math.hypot(x,z)).toBeLessThanOrEqual(flightBoundaryAt(x,z,y)+1e-7);
    }
  });

  it('allows a steering takeover on the second pass and respects the clock and a selected exhibit', () => {
    const ride=new ValleyFlight(new Vector3(0,0,20),0);
    advance(ride,17,hold('KeyW','ShiftLeft'));
    expect(ride.rejoinLookout()).toBe(true);
    advance(ride,.15,hold('KeyD'));
    expect(ride.readout()).toMatchObject({guided:false,canRejoin:true});
    expect(ride.flyTo(PLACES[0])).toBe(true);
    expect(ride.rejoinLookout()).toBe(false);
    advance(ride,.05,hold('KeyD'));
    ride.time=FLIGHT.duration-10;
    expect(ride.rejoinLookout()).toBe(false);
    expect(ride.readout().seconds).toBe(10);
  });

  it('commits a safe lookout landing without creating a station', () => {
    const ride=new ValleyFlight(new Vector3(0,FLIGHT.cruise,20),0);
    advance(ride,15,hold('ShiftLeft','KeyW'));
    expect(ride.readout().canLandOnBridge).toBe(true);
    expect(ride.landOnBridge()).toBe(true);
    expect(ride.readout().phase).toBe('landing');
    expect(ride.landingOnBridge).toBe(true);
    let landed=false;
    for(let frame=0;frame<600&&!landed;frame++)landed=ride.step(1/60,empty,false);
    expect(landed).toBe(true);
    expect(ride.position.toArray()).toEqual([LOOKOUT.x,LOOKOUT.y,LOOKOUT.z]);
    expect(Math.cos(ride.yaw-Math.PI)).toBeCloseTo(1);
    expect(ride.landingAt).toBeUndefined();
  });

  it('launches toward the islands without changing the saved valley bearing or the guided destination',()=>{
    const start=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z),home=new Vector3(2,0,17);
    for(const guided of [false,true]){
      const ride=new ValleyFlight(start,1.7,empty,home);
      ride.summon(2*Math.PI-.4);
      advance(ride,1.6);
      expect(ride.yaw).toBe(0);
      expect(ride.mount(guided)).toBe(true);
      advance(ride,FLIGHT.lift+5);
      if(!guided){
        expect(ride.position.z).toBeLessThan(LOOKOUT.z-30);
        expect(ride.canRejoin).toBe(true);
        ride.returnHome();
      }
      let landed=false;
      for(let i=0;i<1200&&!landed;i++)landed=ride.step(1/30,empty,false);
      expect(landed).toBe(true);
      if(guided)expect(ride.landingAt).toBe(ride.readout().objective.id);
      else{
        expect(ride.position).toEqual(home);
        expect(Math.cos(ride.yaw-1.7)).toBeCloseTo(1);
      }
    }
  });

  it('launches from the lookout to the ceiling and returns to the supplied valley home', () => {
    const home=new Vector3(0,FLIGHT.cruise,20);
    const ride=new ValleyFlight(new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z),Math.PI,empty,home);
    expect(ride.canLandOnBridge).toBe(false);
    advance(ride,FLIGHT.lift+.2,empty);
    expect(ride.origin.toArray()).toEqual([LOOKOUT.x,LOOKOUT.y,LOOKOUT.z]);
    expect(ride.position.y).toBeCloseTo(FLIGHT.ceiling);
    expect(ride.canLandOnBridge).toBe(false);
    ride.position.z=LOOKOUT.z-LOOKOUT.range-1;
    ride.step(1/60,empty,false);
    ride.position.z=LOOKOUT.z-10;
    expect(ride.readout().canLandOnBridge).toBe(true);
    ride.returnHome();
    let landed=false;
    for(let frame=0;frame<900&&!landed;frame++)landed=ride.step(1/60,empty,false);
    expect(landed).toBe(true);
    expect(ride.position).toEqual(home);
  });

  it('waits with the rider on foot until they choose to mount', () => {
    const origin = new Vector3(3, FLIGHT.cruise, 8);
    const flight = new ValleyFlight(origin, .7);
    flight.summon();
    const before = flight.position.clone();
    flight.step(.5, hold('ShiftLeft', 'KeyW'), false);
    expect(flight.time).toBe(0);
    expect(flight.position).toEqual(before);
    expect(flight.readout().seconds).toBe(FLIGHT.duration);
    expect(flight.readout().phase).toBe('calling');
    expect(flight.mount()).toBe(false);
    advance(flight, FLIGHT.duration + 2);
    expect(flight.approach).toBe(1);
    expect(flight.waiting).toBe(true);
    expect(flight.readout().phase).toBe('perched');
    expect(flight.mount()).toBe(true);
    expect(flight.waiting).toBe(false);
    expect(flight.time).toBe(0);
    expect(flight.readout().phase).toBe('rising');
  });

  it.each([0,LOOKOUT.y])('holds altitude through the vault from %i m and keeps the rider seated during lift', y => {
    const home=y===LOOKOUT.y ? new Vector3() : undefined;
    const ride=new ValleyFlight(new Vector3(0,y,home?LOOKOUT.z:0),0,empty,home);
    advance(ride,TAKEOFF.seat/2);
    expect(ride.seated).toBeGreaterThan(0);
    expect(ride.seated).toBeLessThan(1);
    advance(ride,TAKEOFF.seat/2);
    expect(ride.position).toEqual(ride.origin);
    expect(ride.spread).toBe(0);
    expect(ride.seated).toBe(1);
    advance(ride,.22);
    expect(ride.position.y).toBeGreaterThan(y);
    expect(ride.spread).toBeGreaterThan(0);
    expect(ride.seated).toBe(1);
    advance(ride,FLIGHT.lift-1);
    expect(ride.position.y).toBeCloseTo(home?FLIGHT.ceiling:FLIGHT.cruise);
  });

  it('preserves different departure points and turns toward the rim when flying outward', () => {
    const first = new ValleyFlight(new Vector3(FLIGHT.radius - 2, FLIGHT.floor, 0), -Math.PI / 2);
    const second = new ValleyFlight(new Vector3(0, FLIGHT.floor + 1, -(FLIGHT.radius - 2)), 0);
    advance(first, FLIGHT.lift + .2);
    advance(second, FLIGHT.lift + .2);
    const firstOrigin = first.origin.clone();
    const secondOrigin = second.origin.clone();
    let observedTurning = false;
    for (let frame = 0; frame < 105; frame += 1) {
      first.step(1 / 30, hold('KeyW'), false);
      second.step(1 / 30, hold('KeyW'), false);
      observedTurning ||= first.turning || second.turning;
    }
    expect(first.origin).toEqual(firstOrigin);
    expect(second.origin).toEqual(secondOrigin);
    expect(first.position.distanceTo(second.position)).toBeGreaterThan(1);
    expect(observedTurning).toBe(true);
  });

  it('clamps sustained climb and dive to the exported altitude limits', () => {
    const flight = new ValleyFlight(new Vector3(0, FLIGHT.floor, 0), 0);
    advance(flight, FLIGHT.lift + .2);
    let highest = -Infinity;
    let lowest = Infinity;
    for (let frame = 0; frame < 900; frame += 1) {
      flight.step(1 / 30, hold(frame < 450 ? 'ArrowUp' : 'ArrowDown'), false);
      highest = Math.max(highest, flight.position.y);
      lowest = Math.min(lowest, flight.position.y);
    }
    expect(highest).toBeLessThanOrEqual(FLIGHT.ceiling);
    expect(lowest).toBeGreaterThanOrEqual(FLIGHT.floor);
  });

  it.each([20,60,120])('banks through a reversal without flying backwards or spinning the view at %i Hz', hz => {
    const start=new Vector3(0,.1,20);
    const ride=new ValleyFlight(start,0);
    const dt=1/hz;
    advance(ride,6.15,empty,dt);
    ride.returnHome();
    let bank=0, reverse=0, lateral=0, pan=0, landed=false;
    for(let i=0;i<8*hz&&!landed;i++){
      const {x,z}=ride.position;
      landed=ride.step(dt,empty,false);
      const dx=ride.position.x-x,dz=ride.position.z-z;
      reverse+=Math.max(0,dx*Math.sin(ride.yaw)+dz*Math.cos(ride.yaw));
      lateral=Math.max(lateral,Math.abs(ride.position.x));
      bank=Math.max(bank,Math.abs(ride.bank));
      pan=Math.max(pan,Math.abs(ride.viewYaw));
    }
    expect(landed).toBe(true);
    expect(ride.position).toEqual(start);
    expect(bank).toBeGreaterThan(.35);
    expect(lateral).toBeGreaterThan(5);
    expect(reverse).toBeLessThan(.01);
    expect(pan).toBeLessThan(.01);
  });

  it('stays inside the northern rim and faces the saved valley heading when returning from the deck', () => {
    const start=new Vector3(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
    const home=new Vector3(-5.8,.1,-34.4);
    const ride=new ValleyFlight(start,-.7,empty,home);
    expect(ride.yaw).toBe(Math.PI);
    ride.time=16;
    ride.position.set(16.9,82.7,-125.1);
    ride.yaw=-.18;
    ride.returnHome();
    let landed=false;
    for(let i=0;i<600&&!landed;i++){
      const before=ride.position.clone();
      landed=ride.step(1/30,empty,false);
      const {x,y,z}=ride.position;
      expect(Math.hypot(x,z)).toBeLessThanOrEqual(flightBoundaryAt(x,z,y)+1e-6);
      expect(before.distanceTo(ride.position)).toBeLessThan(1);
    }
    expect(landed).toBe(true);
    expect(ride.position).toEqual(home);
    expect(Math.cos(ride.yaw+.7)).toBeCloseTo(1);
    expect(Math.cos(ride.viewYaw+.7)).toBeCloseTo(1);
  });

  it('honours an active recall during takeoff and lands at the exact origin', () => {
    const origin = new Vector3(4, FLIGHT.floor + 2, -6);
    const flight = new ValleyFlight(origin, .4);
    flight.returnHome();
    advance(flight, FLIGHT.lift - .05, hold('KeyW'));
    expect(flight.readout().phase).toBe('returning');
    let landed = false;
    for (let frame = 0; frame < 600; frame += 1) {
      landed = flight.step(1 / 60, hold('KeyW'), false);
      if (landed) break;
    }
    expect(landed).toBe(true);
    expect(flight.position).toEqual(origin);
  });

  it('returns on the duration boundary and touches down at the exact departure point', () => {
    const origin = new Vector3(-8, FLIGHT.floor + 3, 9);
    const flight = new ValleyFlight(origin, -Math.PI / 3);
    advance(flight, FLIGHT.duration - .1, hold('ShiftRight'));
    expect(flight.readout().phase).toBe('flying');
    flight.step(.1, hold('ShiftRight'), false);
    expect(flight.readout().phase).toBe('returning');
    let landed = false;
    for (let frame = 0; frame < 600; frame += 1) {
      landed = flight.step(1 / 60, empty, false);
      if (landed) break;
    }
    expect(landed).toBe(true);
    expect(flight.position).toEqual(origin);
    expect(flight.readout().altitude).toBe(Math.round(origin.y));
  });
});
