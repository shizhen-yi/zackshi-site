import {describe,expect,it,vi} from 'vitest';
import {LoadingManager} from 'three';
import {createLoadingDiagnostics,type LoadingSnapshot} from '../../world/adventure/loading-diagnostics';

describe('loading diagnostics',()=>{
 it('keeps duplicate download/parse items pending independently without changing manager completion',()=>{
  let now=100;const emit=vi.fn(),complete=vi.fn(),progress=vi.fn();
  const manager=new LoadingManager(complete,progress),log=createLoadingDiagnostics(emit,()=>now);
  log.attach(manager,'world');manager.itemStart('/rock.gltf');now=110;manager.itemStart('/rock.gltf');
  now=140;manager.itemEnd('/rock.gltf');
  expect(log.snapshot().resources.map(item=>item.ended)).toEqual([40,null]);expect(complete).not.toHaveBeenCalled();
  now=180;manager.itemEnd('/rock.gltf');expect(log.snapshot().resources.map(item=>item.ended)).toEqual([40,80]);
  expect(complete).toHaveBeenCalledTimes(1);expect(progress).toHaveBeenCalledTimes(2);
 });
 it('retains the fatal snapshot across late abort callbacks and still forwards the real manager callbacks',()=>{
  let now=0;const emitted:LoadingSnapshot[]=[];const error=vi.fn(),complete=vi.fn();
  const manager=new LoadingManager(complete,undefined,error),log=createLoadingDiagnostics(s=>emitted.push(s),()=>now);
  log.attach(manager,'shared');manager.itemStart('/hero.glb?cache=1');now=25000;log.mark('fatal');log.close();
  manager.itemError('/hero.glb?cache=1');manager.itemEnd('/hero.glb?cache=1');
  expect(emitted.at(-1)).toMatchObject({elapsedMs:25000,stage:'fatal',resources:[{url:'/hero.glb',ended:null,failed:false}]});
  expect(error).toHaveBeenCalledOnce();expect(complete).toHaveBeenCalledOnce();
 });
 it('records failed resources, group boundaries and embedded items without exposing data payloads',()=>{
  const log=createLoadingDiagnostics(()=>{},()=>0),shared=new LoadingManager(),world=new LoadingManager();
  log.attach(shared,'shared');log.attach(world,'world');
  shared.itemStart('data:image/png;base64,private');world.itemStart('/ground.jpg');world.itemError('/ground.jpg');world.itemEnd('/ground.jpg');
  expect(log.snapshot().resources).toMatchObject([{group:'shared',url:'embedded:data',ended:null},{group:'world',url:'/ground.jpg',failed:true,ended:0}]);
 });
});
