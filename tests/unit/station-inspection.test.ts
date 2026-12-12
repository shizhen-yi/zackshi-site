import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {createExplorerSightline} from '../../world/adventure/explorer-sightline';
import {createStationInspection, type ArchiveStation} from '../../world/adventure/station-inspection';
import {buildStationInstrument} from '../../world/adventure/legacy-landmarks';
import {createInstrumentKit} from '../../world/adventure/landmark-instruments';
import {PLACES} from '../../world/adventure/terrain';
import {stationFooting} from '../../world/adventure/legacy-landmarks';
import {VIRTUALPAD_ENTRY_YAW} from '../../world/adventure/legacy-landmarks';

describe('station inspection', () => {
  it.each<ArchiveStation>(['virtualpad', 'zhiji', 'painbomber'])('frames the physical %s in the unobscured part of a desktop viewport', id => {
    const walk = new THREE.PerspectiveCamera(56, 1, .12, 1300);
    walk.position.set(10, 2, 20);
    const shot = createStationInspection(id, walk, .62, true);
    expect(shot.update(.05, 1440, 900)).toBe(true);
    const place = PLACES.find(item => item.id === id)!;
    const station = buildStationInstrument(id, createInstrumentKit(0));
    station.update(.8, .05, .6, .2);
    const model = station.root;
    model.position.set(place.x, stationFooting(id, place.x, place.z).top, place.z);
    if (id === 'virtualpad') model.rotation.y = VIRTUALPAD_ENTRY_YAW;
    model.updateMatrixWorld(true);
    const vertices: THREE.Vector3[] = [];
    model.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
      const position = mesh.geometry.attributes.position;
      for (let i = 0; i < position.count; i += 1) vertices.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    });
    const projected = vertices.map(point => point.clone().project(shot.camera));
    expect(projected.length).toBeGreaterThan(0);
    const xs = projected.map(point => (point.x + 1) / 2), ys = projected.map(point => (1 - point.y) / 2);
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(.62);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(.20);
    model.traverse(object => { const mesh = object as THREE.Mesh; if (mesh.isMesh) mesh.geometry.dispose(); });
    expect(shot.update(.05, 1440, 900)).toBe(false);
    expect(shot.update(.05, 1440, 760)).toBe(true);
    expect(shot.camera.aspect).toBe(1440 / 760);
    expect(shot.update(.05, 1440, 760)).toBe(false);
    const vertex = new THREE.Vector3();
    for (let step = 0; step < 12; ++step) {
      shot.rotate(Math.PI / 6);
      shot.update(.05, 1440, 900);
      expect(shot.camera.near).toBe(walk.near);
      const focus = shot.camera.getWorldDirection(vertex).multiplyScalar(shot.foliageDepth).add(shot.camera.position);
      expect(focus.x).toBeCloseTo(place.x);
      expect(focus.z).toBeCloseTo(place.z);
      expect(vertices.every(point => -vertex.copy(point).applyMatrix4(shot.camera.matrixWorldInverse).z > shot.camera.near)).toBe(true);
    }
    // The gate piers continue below ground. Only the part above the plinth
    // needs to fit on screen when looking at the back of the console.
    const exposed = vertices.filter(p=>p.y>=model.position.y);
    for (const [width,height,fraction] of [[801,600,.60],[1440,720,.62],[1920,1080,.67]]) {
      shot.resize(fraction);
      for (let step=0;step<12;step++) {
        shot.rotate(Math.PI/6);
        shot.update(.05,width,height);
        expect(exposed.every(point=>{
          const {x,y}=vertex.copy(point).project(shot.camera);
          return x>=-1 && x<=2*fraction-1 && Math.abs(y)<=1;
        })).toBe(true);
      }
    }
    const original = shot.camera.position.clone();
    shot.rotate(.45); expect(shot.update(.05, 1440, 900)).toBe(true);
    expect(shot.camera.position.distanceTo(original)).toBeGreaterThan(2);
    expect(walk.position.toArray()).toEqual([10, 2, 20]);
    expect(walk.view).toBeNull();
  });

  const readings = [
    {id:"virtualpad",ray:3,dragon:3,gate:3},
    {id:"painbomber",seconds:0},
    {id:"zhiji",hour:9},
  ] as const;
  it.each(readings)("animates $id only on demand, then restores every moving part and shared inlay", reading=>{
    const station=buildStationInstrument(reading.id,createInstrumentKit(0));
    station.update(12, .05, .8, .5);
    const pose=()=>{
      const values:number[]=[];
      station.root.traverse(node=>{
        values.push(...node.position.toArray(),...node.quaternion.toArray());
        if(node instanceof THREE.Mesh)values.push(node.material.emissiveIntensity);
      });
      return values;
    };
    const view=new THREE.PerspectiveCamera(56,1,.12,1300);
    const rest=pose();
    for(const reduced of [false,true]){
      const shot=createStationInspection(reading.id,view,.64,reduced,station.root);
      const render=()=>shot.update(.05,1440,900);
      for(let i=0;i<15;i++)render();
      expect(render()).toBe(false);
      shot.preview(reading);
      expect(render()).toBe(true);
      const first=pose();
      expect(first).not.toEqual(rest);
      let frames=0;
      while(frames<12 && render())frames++;
      expect(frames).toBeLessThan(12);
      expect(frames===0).toBe(reduced);
      expect(pose()).not.toEqual(rest);
      if(!reduced)expect(pose()).not.toEqual(first);
      if(reading.id==="zhiji"){
        const arm=station.root.getObjectByName("ZhijiAlidade")!;
        const angle=arm.rotation.y;
        shot.preview({id:"zhiji",hour:15});
        for(let i=0;i<10;i++)render();
        expect(Math.abs(arm.rotation.y-angle)).toBeCloseTo(Math.PI);
      }
      shot.restore();
      expect(pose()).toEqual(rest);
    }
    station.root.traverse(node=>{if(node instanceof THREE.Mesh){node.geometry.dispose();node.material.dispose();}});
  });

  it('restores foliage after returning from the archive to walking or riding', () => {
    const sightline = createExplorerSightline();
    const material = new THREE.MeshStandardMaterial();
    sightline.attachForInspection(material);
    const shader = {fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {}} as Parameters<THREE.Material['onBeforeCompile']>[0];
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const visibility = shader.uniforms.uExplorerVisibility.value as THREE.Vector3;
    sightline.focus(9,'travel');
    expect(visibility.toArray()).toEqual([0, 0, -9]);
    sightline.focus(14,'inspect');
    expect(visibility.toArray()).toEqual([0, 0, 14]);
    sightline.update(new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, -3));
    expect(visibility.toArray()).toEqual([3, 1, 0]);
    sightline.focus(10,'inspect');
    sightline.update();
    expect(visibility.toArray()).toEqual([0, 0, 0]);
    material.dispose();
  });
});
