import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {airborneStrideRate, createExplorerAnimationBlend, createExplorerFooting, crossedFootstrike, gaitTimeScale, gaitTurnScale, transferGaitPhase} from '../../world/adventure/explorer-gait';

describe('explorer footing', () => {
  it('matches the authored pace to resolved travel and preserves the support phase between gaits', () => {
    expect(gaitTimeScale('Walk', 1.75)).toBe(1);
    expect(gaitTimeScale('Run', 0)).toBe(0);
    expect(transferGaitPhase('Run', 'Walk', .286)).toBeCloseTo(.408);
    expect(transferGaitPhase('Run', 'Walk', .815)).toBeCloseTo(.901);
    const flight = transferGaitPhase('Run', 'Walk', .03);
    expect(transferGaitPhase('Walk', 'Run', flight)).toBeCloseTo(.03);
    expect(crossedFootstrike('Walk', .78, .84)).toBe(1);
    expect(crossedFootstrike('Run', .89, .025)).toBe(1);
    expect(crossedFootstrike('Run', .97, .05)).toBeUndefined();
  });

  it.each([['Walk', .286], ['Run', .408]] as const)('starts %s before the first contact', (gait, contact) => {
    const entry = transferGaitPhase(gait);
    expect(entry).toBeLessThan(contact);
    expect(crossedFootstrike(gait, entry, contact)).toBe(0);
    expect(crossedFootstrike(gait, contact, contact + .01)).toBeUndefined();
  });

  it('shortens the stride during a reversal and restores it as the character faces the input', () => {
    expect(gaitTurnScale(-1)).toBeCloseTo(.18);
    expect(gaitTurnScale(0)).toBeGreaterThan(gaitTurnScale(-1));
    expect(gaitTurnScale(.5)).toBe(1);
    expect(gaitTurnScale(1)).toBe(1);
  });

  it.each([['Walk',.286],['Run',.408]] as const)('prepares the next %s contact without cycling the legs in midair',(gait,strike)=>{
    let phase=strike-.18;
    for(let frame=0;frame<42;frame++){
      phase+=airborneStrideRate(gait,phase,.8)/.8/60;
      expect(phase).toBeLessThan(strike);
    }
    expect(phase).toBeGreaterThan(strike-.01);
  });

  it('keeps the toe planted while walking and releases it gradually after stopping', () => {
    const body = new THREE.Group();
    const hip = new THREE.Bone(), knee = new THREE.Bone(), ankle = new THREE.Bone(), toe = new THREE.Bone();
    hip.name = 'mixamorigLeftUpLeg';
    knee.name = 'mixamorigLeftLeg';
    ankle.name = 'mixamorigLeftFoot';
    toe.name = 'mixamorigLeftToeBase';
    hip.position.y = .92;
    knee.position.set(0, -.43, .095);
    ankle.position.set(0, -.385, -.095);
    toe.position.set(0, -.075, -.16);
    body.add(hip); hip.add(knee); knee.add(ankle); ankle.add(toe);
    const joints = [hip, knee, ankle];
    const idlePose = joints.map(joint => joint.quaternion.clone());
    const restoreIdle = () => joints.forEach((joint, index) => joint.quaternion.copy(idlePose[index]));
    const footing = createExplorerFooting(body);
    const firstStepBody = body.clone();
    const arrivalFooting = createExplorerFooting(firstStepBody);
    arrivalFooting.update('Walk', .286, () => 0, undefined, 0);
    footing.update('Walk', .286, () => 0);
    const planted = footing.toe(0, new THREE.Vector3())!;
    footing.compress(.135);
    expect(body.position.y).toBeCloseTo(-.135);
    expect(footing.toe(0,new THREE.Vector3())!.distanceTo(planted)).toBeLessThan(.001);
    footing.compress(0);
    restoreIdle();
    expect(body.position.y).toBe(0);
    body.position.z = firstStepBody.position.z = -.045;
    footing.update('Walk', .305, () => 0);
    arrivalFooting.update('Walk', .305, () => 0);
    expect(arrivalFooting.toe(0, new THREE.Vector3())!.distanceTo(planted))
      .toBeLessThan(footing.toe(0, new THREE.Vector3())!.distanceTo(planted) * .5);
    restoreIdle();
    body.position.z = -.12;
    footing.update('Walk', .41, () => 0);
    expect(footing.toe(0, new THREE.Vector3())!.distanceTo(planted)).toBeLessThan(.001);
    restoreIdle();
    footing.update('Run', transferGaitPhase('Run', 'Walk', .41), () => 0);
    expect(footing.toe(0, new THREE.Vector3())!.distanceTo(planted)).toBeLessThan(.001);

    restoreIdle();
    footing.update(undefined, 0, () => 0, .06);
    expect(footing.toe(0, new THREE.Vector3())!.distanceTo(planted)).toBeLessThan(.001);
    restoreIdle();
    footing.update(undefined, 0, () => 0, .31);
    expect(footing.toe(0, new THREE.Vector3())!.distanceTo(planted)).toBeGreaterThan(.10);

    restoreIdle();
    body.position.z = 0;
    footing.update('Walk', .41, () => 0);
    // A free toe can sweep beneath the surface as the knees straighten.
    footing.update('Walk', .81, () => 0);
    restoreIdle();
    body.position.y = -.08;
    footing.update(undefined, 0, () => 0, .12);
    expect(footing.toe(0, new THREE.Vector3())!.y).toBeCloseTo(.012, 3);
    restoreIdle();
    body.position.y = 0;
    footing.update('Walk', .41, () => 0);
    // Crossing the reach limit during a pivot must not snap the toe
    // from the old anchor to the far side of the body in one frame.
    restoreIdle();
    body.position.z = -.30;
    footing.update(undefined, 0, () => 0, .016);
    const pivot = footing.toe(0, new THREE.Vector3())!;
    restoreIdle();
    body.position.z = -.32;
    footing.update(undefined, 0, () => 0, .016);
    expect(footing.toe(0, new THREE.Vector3())!.distanceTo(pivot)).toBeLessThan(.04);
  });

  it('keeps the first landing contact lower than an ordinary stride', () => {
    const body = new THREE.Group();
    const hip = new THREE.Bone(), knee = new THREE.Bone(), ankle = new THREE.Bone(), toe = new THREE.Bone();
    hip.name = 'mixamorigLeftUpLeg';
    knee.name = 'mixamorigLeftLeg';
    ankle.name = 'mixamorigLeftFoot';
    toe.name = 'mixamorigLeftToeBase';
    hip.position.y = .98;
    knee.position.set(0, -.43, .095);
    ankle.position.set(0, -.385, -.095);
    toe.position.set(0, -.075, -.16);
    body.add(hip); hip.add(knee); knee.add(ankle); ankle.add(toe);
    const ordinary = createExplorerFooting(body);
    const landing = createExplorerFooting(body.clone());
    ordinary.update('Walk', .286, () => 0);
    landing.update('Walk', .286, () => 0, undefined, 0);
    ordinary.update('Walk', .305, () => 0);
    landing.update('Walk', .305, () => 0, undefined, 0);
    const ordinaryToe = ordinary.toe(0, new THREE.Vector3())!;
    const landingToe = landing.toe(0, new THREE.Vector3())!;
    expect(landingToe.y).toBeGreaterThanOrEqual(.012);
    expect(ordinaryToe.y - landingToe.y).toBeGreaterThan(.01);
  });
});

describe('explorer pose blending', () => {
  it('brakes from the visible stride rate without advancing during pause', () => {
    const mixer = new THREE.AnimationMixer(new THREE.Group());
    const run = mixer.clipAction(new THREE.AnimationClip('Run', 1, [])).setEffectiveTimeScale(1.2);
    const idle = mixer.clipAction(new THREE.AnimationClip('Idle', 1, []));
    const blend = createExplorerAnimationBlend();
    blend.play(run, .15);
    blend.play(idle, .29);
    blend.advance(1 / 60);
    const rate = run.getEffectiveTimeScale();
    expect(rate).toBeGreaterThan(.85);
    expect(rate).toBeLessThan(1.2);
    expect(idle.getEffectiveWeight()).toBeLessThan(.02);
    blend.advance(0);
    expect(run.getEffectiveTimeScale()).toBe(rate);
    blend.advance(.14);
    expect(run.getEffectiveTimeScale()).toBeLessThan(.15);
    blend.advance(.14);
    expect(run.isScheduled()).toBe(false);
  });

  it('continues from the visible pose when sprint is pressed or released mid-blend', () => {
    const body = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(body);
    const clip = (name: string, x: number) => mixer.clipAction(new THREE.AnimationClip(name, 1, [
      new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [x, x]),
    ]));
    const walk = clip('Walk', 0), run = clip('Run', 1), idle = clip('Idle', -1);
    const blend = createExplorerAnimationBlend();
    const step = (dt: number) => {
      blend.advance(dt);
      mixer.update(dt);
    };
    blend.play(walk, .11);
    blend.play(run, .11);
    step(.04);
    const beforeRelease = body.position.x;
    expect(beforeRelease).toBeCloseTo(.04 / .11);
    blend.play(walk, .11);
    step(0);
    expect(body.position.x).toBeCloseTo(beforeRelease);
    step(.01);
    expect(body.position.x).toBeLessThan(beforeRelease);
    const beforePress = body.position.x;
    blend.play(run, .11);
    step(0);
    expect(body.position.x).toBeCloseTo(beforePress);
    step(.01);
    expect(body.position.x).toBeGreaterThan(beforePress);

    blend.play(idle, .15);
    step(.05);
    expect(walk.getEffectiveWeight() + run.getEffectiveWeight() + idle.getEffectiveWeight()).toBeCloseTo(1);
    step(.11);
    expect(body.position.x).toBeCloseTo(-1);
    expect(walk.isScheduled()).toBe(false);
    expect(run.isScheduled()).toBe(false);
  });
});
