import * as THREE from 'three';
import {expect,test} from 'vitest';
import {createTerrainTileDraw,prepareTerrainTileBounds} from '../../world/adventure/terrain-draw-tiles';

test('the cached index covers a nearby view and refreshes on a same-sized move', () => {
 const columns = 96, rows = 72;
 const ground = new THREE.PlaneGeometry(columns,rows,columns,rows);
 const mesh = new THREE.Mesh(ground);
 const tiles = prepareTerrainTileBounds(ground,columns,rows)!;
 const clipped = createTerrainTileDraw(mesh,columns,tiles)!;
 const camera = new THREE.OrthographicCamera(-3,3,3,-3,.1,100);
 const source = ground.index!.array.slice();
 const point = ground.getAttribute('position');
 function inspect(x:number) {
  camera.position.set(x,15,12);
  camera.lookAt(x,15,0);
  camera.updateMatrixWorld();
  let version = -1, count = 0;
  clipped.draw(camera,()=>{
   const index = mesh.geometry.index!;
   version = index.version;
   count = mesh.geometry.drawRange.count;
   expect(mesh.geometry).not.toBe(ground);
   expect(mesh.geometry.getAttribute('position')).toBe(point);
   const covered = new Set(index.array.slice(0,count));
   for (let vertex = 0; vertex < point.count; vertex++) {
    if (Math.abs(point.getX(vertex)-x) <= 3 && Math.abs(point.getY(vertex)-15) <= 3) {
     expect(covered.has(vertex)).toBe(true);
    }
   }
  });
  expect(mesh.geometry).toBe(ground);
  expect(count).toBeLessThan(source.length);
  return {version,count};
 }
 const left = inspect(-12);
 expect(inspect(-11.9)).toEqual(left);
 const right = inspect(12);
 expect(right.count).toEqual(left.count);
 expect(right.version).toBeGreaterThan(left.version);
 expect(ground.index!.array).toEqual(source);
 clipped.dispose();
 ground.dispose();
});

test('keeps the shared draw callback alive while hiding an entirely offscreen tile mesh', () => {
 const columns = 24, rows = 24;
 const ground = new THREE.PlaneGeometry(columns,rows,columns,rows);
 const mesh = new THREE.Mesh(ground);
 const tiles = prepareTerrainTileBounds(ground,columns,rows)!;
 const clipped = createTerrainTileDraw(mesh,columns,tiles)!;
 const camera = new THREE.OrthographicCamera(-3,3,3,-3,.1,100);
 camera.position.set(80,80,12); camera.lookAt(80,80,0); camera.updateMatrixWorld();
 let callbackCalls = 0;
 clipped.draw(camera,()=>{callbackCalls += 1; expect(mesh.visible).toBe(false);});
 expect(callbackCalls).toBe(1);
 expect(mesh.visible).toBe(true);
 expect(()=>clipped.draw(camera,()=>{throw new Error('render failed');})).toThrow('render failed');
 expect(mesh.visible).toBe(true);
 expect(ground.drawRange.count).toBe(Infinity);
 clipped.dispose(); ground.dispose();
});
