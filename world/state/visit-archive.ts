import {createHash, randomUUID} from "node:crypto";
import {link, mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {head, put} from "@vercel/blob";
import {readVisitSnapshot, type VisitSnapshot} from "./visit-events";

type VisitKind = "checkpoint" | "exit" | "legacy";
type Device = "desktop" | "phone" | "tablet";

const maxPayloadBytes = 1536;
const previewRetentionDays = 35;
const noStore = {"Cache-Control":"no-store"};
const rateWindowMs = 60_000;
const rateLimit = 30;
const globalRateLimit = 120;
// The instance budget also bounds this map to 120 distinct keys per window.
const requestCounts = new Map<string, number>();
let globalWindowStartedAt = 0;
let globalWindowCount = 0;
const oversizedBody = Symbol("oversized-body");

function response(status: number, extraHeaders?: Record<string, string>) {
  return new Response(null, {status, headers:{...noStore, ...extraHeaders}});
}

function archiveEnabled() {
  return process.env.VISIT_ARCHIVE_ENABLED === "1";
}

function requestKey(request: Request) {
  // Vercel sets this platform-owned header. On local/other hosts do not trust
  // client-supplied forwarding headers, so all requests share one safe bucket.
  if (process.env.VERCEL === "1") return request.headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim() || "vercel-unknown";
  return "local-instance";
}

function allowedByRateLimit(request: Request) {
  const now = Date.now();
  if (now - globalWindowStartedAt >= rateWindowMs) {
    globalWindowStartedAt = now;
    globalWindowCount = 0;
    requestCounts.clear();
  }
  if (globalWindowCount >= globalRateLimit) return false;
  const key = requestKey(request);
  const used = requestCounts.get(key) ?? 0;
  if (used >= rateLimit) return false;
  requestCounts.set(key, used + 1);
  globalWindowCount += 1;
  return true;
}

function sameOrigin(request: Request, legacy: boolean) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return legacy || site === "same-origin";
  if (!URL.canParse(origin)) return false;
  const sender = new URL(origin);
  return sender.origin === origin
    && [new URL(request.url).host, request.headers.get("host")].includes(sender.host)
    && (sender.protocol === "https:" || sender.hostname === "localhost" || sender.hostname === "127.0.0.1");
}

function deviceType(userAgent: string): Device | null {
  if (/iPad|Tablet|Kindle|Silk|Android(?!.*Mobile)/i.test(userAgent)) return "tablet";
  if (/iPhone|iPod|Mobile/i.test(userAgent)) return "phone";
  if (/Windows NT|Macintosh|Linux x86|CrOS/i.test(userAgent)) return "desktop";
  return null;
}

function referralHost(value: unknown) {
  if (typeof value !== "string" || value.length > 253) return null;
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value)
    ? value.toLowerCase() : null;
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxPayloadBytes) {
        await reader.cancel();
        return oversizedBody;
      }
      text += decoder.decode(value, {stream:true});
    }
    return JSON.parse(text + decoder.decode()) as {data?: unknown; kind?: unknown; referrerHost?: unknown} | null;
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}

async function writeLocal(root: string, pathname: string, json: string) {
  const destination = join(root, pathname);
  const temporary = destination + "." + randomUUID() + ".tmp";
  await mkdir(dirname(destination), {recursive:true});
  try {
    await writeFile(temporary, json, {flag:"wx", mode:0o600});
    try {
      await link(temporary, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    await rm(temporary, {force:true});
  }
}

async function archive(request: Request, snapshot: VisitSnapshot, kind: VisitKind, referrerHost: string | null) {
  const receivedAt = Date.now();
  const userAgent = request.headers.get("user-agent") ?? "";
  const country = request.headers.get("x-vercel-ip-country");
  const record = {
    receivedAt, snapshot, kind, referrerHost,
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    device: deviceType(userAgent),
    test: /ZackShiVisitCheck|HeadlessChrome|Globalping|\bbot\b|crawler|spider/i.test(userAgent),
  };
  const day = new Date(receivedAt).toISOString().slice(0, 10);
  const scope = process.env.VERCEL_ENV === "production" ? "production" :
    process.env.VERCEL_ENV === "preview" ? "preview" : "test";
  const digest = createHash("sha256").update(JSON.stringify({snapshot,kind,referrerHost})).digest("hex").slice(0, 12);
  const pathname = `visits/v2/${scope}/${day}/${snapshot.id}-${snapshot.revision}-${digest}.json`;
  const json = JSON.stringify(record);
  const local = process.env.VISIT_ARCHIVE_DIR;
  if (local && !process.env.VERCEL) return writeLocal(local, pathname, json);
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN ?? process.env.VERCEL_BLOB_READ_WRITE_TOKEN;
  const blobOptions = blobToken ? {token: blobToken} : {};
  try {
    await put(pathname, json, {
      access:"private", contentType:"application/json",
      ...(scope === "production" ? {} : {ttlDays:previewRetentionDays}),
      ...blobOptions,
    });
  } catch (error) {
    // A retry can arrive after the first write committed but before its response reached the browser.
    if (error instanceof Error && /blob already exists/i.test(error.message)) {
      await head(pathname, blobOptions);
      return;
    }
    throw error;
  }
}

export async function acceptVisit(request: Request, legacy = false) {
  // Keep the public clone's endpoints inert. This check runs before parsing or
  // touching Blob/local storage, so an attacker cannot spend archive quota
  // until the operator explicitly enables collection.
  if (!archiveEnabled()) return response(404);
  const declaredLength = Number(request.headers.get("content-length"));
  if (!legacy && Number.isFinite(declaredLength) && declaredLength > maxPayloadBytes) return response(413);
  if (legacy && new URL(request.url).pathname.length > 1000) return response(413);
  if (!sameOrigin(request, legacy)) return response(403);
  if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return response(204);
  if (!allowedByRateLimit(request)) return response(429, {"Retry-After":"60"});

  const record = legacy ? undefined : await readBody(request);
  if (record === oversizedBody) return response(413);
  const path = legacy ? new URL(request.url).pathname : record?.data;
  const kind = legacy ? "legacy" : record?.kind;
  const snapshot = typeof path === "string" ? readVisitSnapshot(path) : null;
  if (!snapshot || (kind !== "exit" && kind !== "checkpoint" && kind !== "legacy")) return response(400);
  if (kind === "legacy" && !legacy) return response(400);

  try {
    await archive(request, snapshot, kind, referralHost(record?.referrerHost));
    return response(204);
  } catch {
    // Keep ingestion failures searchable without logging the visit or credentials.
    console.error("visit-archive write failed");
    return response(503);
  }
}
