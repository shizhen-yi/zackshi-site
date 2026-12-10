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
