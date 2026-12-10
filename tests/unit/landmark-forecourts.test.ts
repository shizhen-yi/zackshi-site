import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {buildLandmarkForecourts} from '../../world/adventure/landmark-forecourts';
import {LOCOMOTION_CONSTANTS} from '../../world/adventure/locomotion';
import {PLACES, SOLIDS, terrainHeight} from '../../world/adventure/terrain';
import {TRAIL_ROUTES, trailCurve} from '../../world/adventure/stone-trails';

describe('landmark arrival spaces', () => {
  it('leaves the walkable route centre and travel landing clear of new walls', () => {
    const forecourts = buildLandmarkForecourts(new THREE.Group());
    const radius = LOCOMOTION_CONSTANTS.playerRadius;
    const route = TRAIL_ROUTES.flatMap(points => trailCurve(points).getSpacedPoints(500))
      .filter(point => SOLIDS.every(solid => Math.hypot(point.x - solid.x, point.z - solid.z) > solid.r + radius));
    for (const point of route) for (const wall of forecourts.colliders) {
      expect(Math.hypot(point.x - wall.x, point.z - wall.z)).toBeGreaterThan(wall.r + radius);
    }
    for (const place of PLACES) for (const wall of forecourts.colliders) {
      expect(Math.hypot(place.x - wall.x, place.z + 6.5 - wall.z)).toBeGreaterThan(wall.r + 1);
    }
    forecourts.dispose();
  });

  it('keeps paving visible from above and close to the actual walking surface', () => {
    const forecourts = buildLandmarkForecourts(new THREE.Group());
    let pavingCount = 0;
    for (const object of forecourts.root.children) {
      const position = (object as THREE.Mesh).geometry.getAttribute('position');
      const uv = (object as THREE.Mesh).geometry.getAttribute('uv');
      for (let i = 0; i < position.count; i += 3) {
        const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(position, i + offset));
        if (vertices.some(vertex => vertex.y - terrainHeight(vertex.x, vertex.z) > .04)) continue;
        const [a, b, c] = vertices;
        vertices.forEach((vertex, offset) => {
          expect(uv.getX(i + offset)).toBeCloseTo(vertex.x * .18, 5);
          expect(uv.getY(i + offset)).toBeCloseTo(vertex.z * .18, 5);
        });
        const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
        expect(normal.y).toBeGreaterThan(0);
        for (const [u, v] of [[1 / 3, 1 / 3], [.5, 0], [0, .5], [.5, .5]]) {
          const sample = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
          const clearance = sample.y - terrainHeight(sample.x, sample.z);
          expect(clearance).toBeGreaterThan(-.01);
          expect(clearance).toBeLessThan(.05);
        }
        pavingCount += 1;
      }
    }
    expect(pavingCount).toBeGreaterThan(100);
    forecourts.dispose();
  });

  it('gives raised stone faces usable texture area and keeps their cap inside collision bounds', () => {
    const forecourts = buildLandmarkForecourts(new THREE.Group());
    let wallFaces = 0, bevelFaces = 0;
    for (const object of forecourts.root.children) {
      const geometry = (object as THREE.Mesh).geometry;
      const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
      for (let i = 0; i < position.count; i += 3) {
        const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(position, i + offset));
        if (vertices.every(vertex => vertex.y - terrainHeight(vertex.x, vertex.z) < .08)) continue;
        const [a, b, c] = vertices;
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        const uvArea = Math.abs((uv.getX(i + 1) - uv.getX(i)) * (uv.getY(i + 2) - uv.getY(i)) - (uv.getX(i + 2) - uv.getX(i)) * (uv.getY(i + 1) - uv.getY(i)));
        expect(uvArea).toBeGreaterThan(1e-8);
        const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
        const collider = forecourts.colliders.find(wall => Math.hypot(center.x - wall.x, center.z - wall.z) < wall.r);
        expect(collider).toBeDefined();
        for (const vertex of vertices) expect(vertex.y).toBeLessThanOrEqual(collider!.height + 1e-6);
        if (Math.abs(normal.y) < .1) wallFaces += 1;
        if (normal.y > .1 && normal.y < .99) bevelFaces += 1;
      }
    }
    expect(wallFaces).toBeGreaterThan(0);
    expect(bevelFaces).toBeGreaterThan(0);
    forecourts.dispose();
  });

  it('keeps a grounded triangle budget for each landmark forecourt', () => {
    const forecourts = buildLandmarkForecourts(new THREE.Group());
    for (const id of ['painbomber', 'zhiji', 'virtualpad'] as const) {
      const mesh = forecourts.root.getObjectByName(`${id}_Forecourt`) as THREE.Mesh;
      expect(mesh).toBeDefined();
      const position = mesh.geometry.getAttribute('position');
      let groundTriangles = 0;
      for (let i = 0; i < position.count; i += 3) {
        const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(position, i + offset));
        if (vertices.every(vertex => Math.abs(vertex.y - terrainHeight(vertex.x, vertex.z)) < .06)) groundTriangles += 1;
      }
      expect(groundTriangles, `${id} needs grounded forecourt triangles`).toBeGreaterThan(4);
    }
    forecourts.dispose();
  });
});
