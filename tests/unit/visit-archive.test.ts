import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const {put, head} = vi.hoisted(() => ({
  put: vi.fn(async () => ({url:"https://blob.example/visit.json"})),
  head: vi.fn(async () => ({url:"https://blob.example/visit.json"})),
}));
vi.mock("@vercel/blob", () => ({put, head}));

import {visitSnapshotPath, type VisitSnapshot} from "../../world/state/visit-events";

let acceptVisit: typeof import("../../world/state/visit-archive").acceptVisit;

const snapshot: VisitSnapshot = {
  id: "0123456789abcdef", revision: 1, locale: "zh", edition: "3d",
  visibleTenths: 2, actions: [],
};

function request(body?: unknown, ip = "203.0.113.1") {
  return new Request("https://example.test/api/visit/v2", {
    method: "POST",
    headers: {
      origin: "https://example.test", "sec-fetch-site": "same-origin",
      "content-type": "application/json", "x-vercel-forwarded-for": ip,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function payload(kind: "checkpoint" | "exit" = "checkpoint") {
  return {data: visitSnapshotPath(snapshot), kind};
}

describe("visit archive ingress", () => {
  beforeEach(async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "0";
    process.env.VERCEL = "1";
    delete process.env.VISIT_ARCHIVE_DIR;
    put.mockClear();
    head.mockClear();
    vi.resetModules();
    ({acceptVisit} = await import("../../world/state/visit-archive"));
  });

  afterEach(() => {
    delete process.env.VISIT_ARCHIVE_ENABLED;
    delete process.env.VERCEL;
    delete process.env.VISIT_ARCHIVE_DIR;
  });

  it("fails closed without touching configured storage", async () => {
    process.env.VISIT_ARCHIVE_DIR = "/tmp/should-not-be-used";
    const result = await acceptVisit(request(payload()));
    expect(result.status).toBe(404);
    expect(put).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
  });

  it("keeps the legacy v1 path inert while disabled", async () => {
    const value = new Request(`https://example.test${visitSnapshotPath(snapshot)}`, {
      method: "POST", headers: {origin:"https://example.test", "sec-fetch-site":"same-origin"},
    });
    expect((await acceptVisit(value, true)).status).toBe(404);
    expect(put).not.toHaveBeenCalled();
  });

  it("requires the exact opt-in value and writes when enabled", async () => {
    delete process.env.VISIT_ARCHIVE_DIR;
    process.env.VISIT_ARCHIVE_ENABLED = "true";
    expect((await acceptVisit(request(payload()))).status).toBe(404);
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    expect((await acceptVisit(request(payload(), "203.0.113.2"))).status).toBe(204);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("respects DNT before storage", async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    const value = request(payload(), "203.0.113.3");
    value.headers.set("dnt", "1");
    expect((await acceptVisit(value)).status).toBe(204);
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before the archive", async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    const value = request(payload(), "203.0.113.5");
    value.headers.set("origin", "https://attacker.example");
    expect((await acceptVisit(value)).status).toBe(403);
    expect(put).not.toHaveBeenCalled();
  });

  it("honors the global privacy control header", async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    const value = request(payload(), "203.0.113.6");
    value.headers.set("sec-gpc", "1");
    expect((await acceptVisit(value)).status).toBe(204);
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects oversized bodies while streaming", async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    const large = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(2000)));
        controller.close();
      },
    });
    const init: RequestInit & {duplex: "half"} = {
      method: "POST", body: large, duplex: "half",
      headers: {origin:"https://example.test", "sec-fetch-site":"same-origin"},
    };
    const value = new Request("https://example.test/api/visit/v2", init);
    expect((await acceptVisit(value)).status).toBe(413);
    expect(put).not.toHaveBeenCalled();
  });

  it("caps aggregate writes and per-origin writes", async () => {
    process.env.VISIT_ARCHIVE_ENABLED = "1";
    for (let index = 0; index < 30; index += 1) {
      expect((await acceptVisit(request(payload(), "203.0.114.1"))).status).toBe(204);
    }
    expect((await acceptVisit(request(payload(), "203.0.114.1"))).status).toBe(429);
    for (let index = 0; index < 90; index += 1) {
      expect((await acceptVisit(request(payload(), `203.0.114.${index + 10}`))).status).toBe(204);
    }
    const legacy = new Request("https://example.test" + visitSnapshotPath(snapshot), {
      method: "POST", headers: {origin:"https://example.test", "x-vercel-forwarded-for":"198.51.100.250"},
    });
    const capped = await acceptVisit(legacy, true);
    expect(capped.status).toBe(429);
    expect(capped.headers.get("retry-after")).toBe("60");
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_001);
    try {
      expect((await acceptVisit(legacy, true)).status).toBe(204);
    } finally {
      clock.mockRestore();
    }
  });
});
