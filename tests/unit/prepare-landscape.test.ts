import {afterEach, describe, expect, it, vi} from "vitest";
import {prepareLandscape} from "../../world/adventure/prepare-landscape";

type Handler = ((event: MessageEvent) => void) | null;

class WorkerStub {
  static instances: WorkerStub[] = [];
  onmessage: Handler = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { WorkerStub.instances.push(this); }
}

describe("prepareLandscape worker lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    WorkerStub.instances = [];
  });

  function enableWorker() {
    vi.stubGlobal("Worker", WorkerStub);
    vi.stubGlobal("WebGL2RenderingContext", class {});
  }

  it("returns immediately when the worker cannot be constructed or the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await prepareLandscape(false, controller.signal)).toBeUndefined();

    class BrokenWorker { constructor() { throw new Error("worker unavailable"); } }
    vi.stubGlobal("Worker", BrokenWorker);
    vi.stubGlobal("WebGL2RenderingContext", class {});
    expect(await prepareLandscape(true, new AbortController().signal)).toBeUndefined();
  });

  it("posts compact mode and resolves the structured landscape message", async () => {
    enableWorker();
    const promise = prepareLandscape(true, new AbortController().signal);
    const worker = WorkerStub.instances[0];
    expect(worker.postMessage).toHaveBeenCalledWith(true);
    const data = {basin: {attributes: {}, index: new Uint16Array()}, basinParameters: {}, mountain: {attributes: {}, index: new Uint16Array()}, targets: new Float32Array([1, 2, 3])};
    worker.onmessage?.({data} as MessageEvent);
    await expect(promise).resolves.toBe(data);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it.each([true, false])("joins the two desktop workers in either completion order (forest first %s)", async forestFirst => {
    enableWorker();
    vi.stubGlobal("window", {navigator: {hardwareConcurrency: 8}});
    const promise = prepareLandscape(false, new AbortController().signal);
    const [forest, survey] = WorkerStub.instances;
    expect(survey.postMessage).toHaveBeenCalledWith("terrain");
    const vegetation = {patches: [], insects: [], colliders: [{x: 1, z: 2}]};
    const ground = {targets: new Float32Array([2, 3, 4])};
    const finishForest = () => forest.onmessage?.({data: vegetation} as MessageEvent);
    const finishTerrain = () => survey.onmessage?.({data: ground} as MessageEvent);
    const [first, second] = forestFirst ? [finishForest, finishTerrain] : [finishTerrain, finishForest];
    first();
    await Promise.resolve();
    second();
    await expect(promise).resolves.toEqual({targets: ground.targets, vegetation});
    expect(forest.terminate).toHaveBeenCalledOnce();
    expect(survey.terminate).toHaveBeenCalledOnce();
  });

  it("keeps the terrain and allows in-scene planting when only the forest fails", async () => {
    enableWorker();
    vi.stubGlobal("window", {navigator: {hardwareConcurrency: 4}});
    const promise = prepareLandscape(false, new AbortController().signal);
    const [forest, survey] = WorkerStub.instances;
    forest.onerror?.({preventDefault: vi.fn()} as unknown as ErrorEvent);
    const ground = {targets: new Float32Array([1])};
    survey.onmessage?.({data: ground} as MessageEvent);
    const result = await promise;
    expect(result).toBe(ground);
    expect(result?.vegetation).toBeUndefined();
    expect(WorkerStub.instances).toHaveLength(2);
  });

  it("discards the completed terrain when leaving before the forest arrives", async () => {
    enableWorker();
    vi.stubGlobal("window", {navigator: {hardwareConcurrency: 8}});
    const abort = new AbortController();
    const promise = prepareLandscape(false, abort.signal);
    const [forest, survey] = WorkerStub.instances;
    survey.onmessage?.({data: {}} as MessageEvent);
    await Promise.resolve();
    abort.abort();
    await expect(promise).resolves.toBeUndefined();
    expect(forest.terminate).toHaveBeenCalledOnce();
    expect(survey.terminate).toHaveBeenCalledOnce();
  });

  it.each([[false, 2], [true, 8]] as const)("retains single-worker entry for compact=%s with %d cores", async (compact, cores) => {
    enableWorker();
    vi.stubGlobal("window", {navigator: {hardwareConcurrency: cores}});
    const promise = prepareLandscape(compact, new AbortController().signal);
    expect(WorkerStub.instances).toHaveLength(1);
    const [worker] = WorkerStub.instances;
    expect(worker.postMessage).toHaveBeenCalledWith(compact);
    worker.onmessage?.({data: {}} as MessageEvent);
    await expect(promise).resolves.toEqual({});
  });

  it("cancels and terminates when the caller aborts", async () => {
    enableWorker();
    const controller = new AbortController();
    const promise = prepareLandscape(false, controller.signal);
    const worker = WorkerStub.instances[0];
    controller.abort();
    await expect(promise).resolves.toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("ignores a late worker message after abort and terminates only once", async () => {
    enableWorker();
    const controller = new AbortController();
    const promise = prepareLandscape(false, controller.signal);
    const worker = WorkerStub.instances[0];
    controller.abort();
    await expect(promise).resolves.toBeUndefined();
    worker.onmessage?.({data: {late: true}} as MessageEvent);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("cancels a stalled worker at the five second timeout", async () => {
    enableWorker();
    vi.useFakeTimers();
    const promise = prepareLandscape(false, new AbortController().signal);
    const worker = WorkerStub.instances[0];
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(promise).resolves.toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("cancels on postMessage and worker errors", async () => {
    enableWorker();
    class ThrowWorker extends WorkerStub {
      override postMessage = vi.fn(() => { throw new Error("clone failed"); });
    }
    vi.stubGlobal("Worker", ThrowWorker);
    const rejectedPost = prepareLandscape(false, new AbortController().signal);
    await expect(rejectedPost).resolves.toBeUndefined();
    expect(WorkerStub.instances[0].terminate).toHaveBeenCalledOnce();

    vi.stubGlobal("Worker", WorkerStub);
    const rejectedWorker = prepareLandscape(false, new AbortController().signal);
    const worker = WorkerStub.instances.at(-1)!;
    worker.onerror?.({preventDefault: vi.fn()} as unknown as ErrorEvent);
    await expect(rejectedWorker).resolves.toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
