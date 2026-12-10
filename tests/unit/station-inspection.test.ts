import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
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
    const projected: THREE.Vector3[] = [];
    model.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
      const position = mesh.geometry.attributes.position;
      for (let i = 0; i < position.count; i += 1) projected.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).project(shot.camera));
    });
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
    const original = shot.camera.position.clone();
    shot.rotate(.45); expect(shot.update(.05, 1440, 900)).toBe(true);
    expect(shot.camera.position.distanceTo(original)).toBeGreaterThan(2);
    expect(walk.position.toArray()).toEqual([10, 2, 20]);
    expect(walk.view).toBeNull();
  });
});
