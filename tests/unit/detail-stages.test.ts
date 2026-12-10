import {expect, it} from 'vitest';
import {runDetailStages} from '../../world/adventure/detail-stages';

it('yields before each group and cancels geometry still waiting for a frame', async () => {
  const built: number[] = [];
  const controller = new AbortController();
  let next!: () => void;
  const wait = () => new Promise<void>(resolve => { next = resolve; });
  const ready = runDetailStages([() => built.push(1), () => built.push(2)], controller.signal, wait);
  expect(built).toEqual([]);
  next(); await Promise.resolve();
  expect(built).toEqual([1]);
  controller.abort(); next(); await ready;
  expect(built).toEqual([1]);
});
