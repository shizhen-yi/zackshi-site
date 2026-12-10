#!/usr/bin/env node

/**
 * Read-only weekly report for the private visit archive.
 *
 * Archive layout:
 *   visits/v2/{production|preview|test}/YYYY-MM-DD/<blob>.json
 *
 * The report intentionally says "observed".  A successful read of an archive
 * prefix does not prove that every visitor reached the collector.
 */

import {readdir, readFile} from "node:fs/promises";
import {join, relative} from "node:path";
import {parseArgs} from "node:util";

const timezone = "Asia/Shanghai";
const scopes = new Set(["production", "preview", "test"]);

const {values} = parseArgs({
  options: {
    days: {type: "string", default: "7"},
    scope: {type: "string", default: "production"},
    "local-dir": {type: "string"},
    "now": {type: "string"},
  },
});

const days = Number(values.days);
if (!Number.isInteger(days) || days < 1 || days > 366) throw new Error("--days expects a whole number from 1 to 366");
const scope = values.scope;
if (!scopes.has(scope)) throw new Error("--scope expects production, preview, or test");

function partsAt(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}

function dateKey(date) {
  const p = partsAt(date);
  return `${p.year}-${p.month}-${p.day}`;
}

function utcDateKey(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(key, amount) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}

const now = values.now ? new Date(values.now) : new Date();
if (!Number.isFinite(now.getTime())) throw new Error("--now expects an ISO timestamp");
const windowEnd = new Date(now.getTime());
const windowStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
const startKey = utcDateKey(windowStart);
const endKey = utcDateKey(windowEnd);
const wantedDates = [];
for (let key = startKey; key <= endKey; key = addDays(key, 1)) wantedDates.push(key);
const wantedDateSet = new Set(wantedDates);
const wantedMonths = new Set(wantedDates.map(day => day.slice(0, 7)));

function isEnvelope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const snapshot = value.snapshot;
  return Number.isFinite(value.receivedAt) && (value.kind === "checkpoint" || value.kind === "exit" || value.kind === "legacy") &&
    snapshot && typeof snapshot.id === "string" && Number.isInteger(snapshot.revision) &&
    (snapshot.locale === "zh" || snapshot.locale === "en") && (snapshot.edition === "3d" || snapshot.edition === "text") &&
    Number.isFinite(snapshot.visibleTenths) && Array.isArray(snapshot.actions);
}

function parseRecords(text, source) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const value = JSON.parse(trimmed);
    return Array.isArray(value) ? value.map((record, index) => ({record, source: `${source}#${index + 1}`})) : [{record: value, source}];
  } catch {
    return trimmed.split(/\r?\n/).filter(Boolean).map((line, index) => {
      try { return {record: JSON.parse(line), source: `${source}#${index + 1}`}; }
      catch { return {record: null, source: `${source}#${index + 1}`}; }
    });
  }
}

async function walk(root) {
  const result = [];
  async function visit(directory) {
    for (const item of await readdir(directory, {withFileTypes: true})) {
      const full = join(directory, item.name);
      if (item.isDirectory()) await visit(full);
      else if (item.isFile()) result.push(full);
    }
  }
  await visit(root);
  return result;
}

async function readLocal(root) {
  const archiveRoot = join(root, "visits", "v2", scope);
  const files = await walk(archiveRoot).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const records = [];
  for (const file of files) {
    const key = relative(archiveRoot, file).split("/")[0];
    if (!wantedDateSet.has(key)) continue;
    records.push(...parseRecords(await readFile(file, "utf8"), file));
  }
  return {records, sources: files.filter(file => wantedDateSet.has(relative(archiveRoot, file).split("/")[0])).length};
}

async function readBlob() {
  let blob;
  try { blob = await import("@vercel/blob"); }
  catch { throw new Error("Vercel Blob SDK is not installed; use --local-dir for local validation"); }
  const token = process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL_BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("Missing BLOB_READ_WRITE_TOKEN (or VERCEL_BLOB_READ_WRITE_TOKEN)");
  const records = [];
  let cursor;
  let sources = 0;
  for (const month of wantedMonths) {
    const prefix = `visits/v2/${scope}/${month}-`;
    do {
      const page = await blob.list({prefix, token, cursor, limit: 1000});
      for (const item of page.blobs ?? []) {
        const archiveDay = item.pathname.split("/")[3];
        if (!wantedDateSet.has(archiveDay)) continue;
        sources++;
        const response = await blob.get(item.url, {access: "private", token});
        if (!response?.stream) throw new Error("An archived record could not be read: " + item.pathname);
        records.push(...parseRecords(await new Response(response.stream).text(), item.pathname || item.url));
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return {records, sources};
}

function normalize(record, source) {
  if (!isEnvelope(record)) return null;
  const receivedAt = new Date(record.receivedAt).getTime();
  if (!Number.isFinite(receivedAt) || receivedAt < windowStart.getTime() || receivedAt > windowEnd.getTime()) return null;
  return {...record, receivedAt, source};
}

const loaded = values["local-dir"] ? await readLocal(values["local-dir"]) : await readBlob();
const valid = [];
let invalid = 0;
for (const item of loaded.records) {
  const normalized = normalize(item.record, item.source);
  if (normalized) valid.push(normalized); else invalid++;
}

const bySession = new Map();
for (const record of valid) {
  const previous = bySession.get(record.snapshot.id);
  if (!previous || record.snapshot.revision > previous.snapshot.revision ||
      (record.snapshot.revision === previous.snapshot.revision && record.receivedAt > previous.receivedAt)) bySession.set(record.snapshot.id, record);
}
const allLatest = [...bySession.values()].sort((a, b) => b.receivedAt - a.receivedAt);
const selected = allLatest.filter(record => scope === "test" ? record.test === true : record.test !== true);
const daily = {};
const editions = {};
for (const {receivedAt, snapshot} of selected) {
  const day = dateKey(new Date(receivedAt));
  daily[day] = (daily[day] ?? 0) + 1;
  const view = `${snapshot.locale}-${snapshot.edition}`;
  editions[view] = (editions[view] ?? 0) + 1;
}
const durations = selected.map(record => record.snapshot.visibleTenths / 10).sort((a, b) => a - b);
const median = durations.length ? durations.length % 2 ? durations[(durations.length - 1) / 2] : (durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2 : null;
const actions = {};
for (const record of selected) for (const action of record.snapshot.actions) {
  const item = actions[action.name] || (actions[action.name] = {visits: 0, events: 0});
  item.events++;
}
for (const record of selected) for (const action of new Set(record.snapshot.actions.map(action => action.name))) actions[action].visits++;

const observed = valid.map(record => record.receivedAt).sort((a, b) => a - b);
const observedStart = observed.length ? new Date(observed[0]).toISOString() : null;
const observedEnd = observed.length ? new Date(observed.at(-1)).toISOString() : null;
const dayCoverage = wantedDates.filter(key => valid.some(record => utcDateKey(new Date(record.receivedAt)) === key));

console.log(JSON.stringify({
  scope, timezone, requestedDays: days,
  requestedWindow: {start: windowStart.toISOString(), end: windowEnd.toISOString(), archiveUtcStart: startKey, archiveUtcEnd: endKey, localStart: dateKey(windowStart), localEnd: dateKey(windowEnd)},
  observedWindow: {start: observedStart, end: observedEnd, archiveDaysWithRecords: dayCoverage, archiveDaysWithoutRecords: wantedDates.filter(key => !dayCoverage.includes(key))},
  coverage: {complete: false, statement: "Observed archive records only; this report does not prove full visitor coverage."},
  source: values["local-dir"] ? {mode: "local-dir", root: values["local-dir"], blobsOrFilesRead: loaded.sources} : {mode: "vercel-blob", blobsRead: loaded.sources},
  recordsRead: loaded.records.length, validRecords: valid.length, invalidRecords: invalid,
  anonymousSessions: selected.length,
  latestCheckpointOnly: selected.filter(record => record.kind === "checkpoint").length,
  dailySessions: daily, editions,
  excludedTestSessions: allLatest.filter(record => record.test === true).length,
  medianVisibleSeconds: median, totalVisibleSeconds: selected.reduce((sum, record) => sum + record.snapshot.visibleTenths / 10, 0),
  actions, recent: selected.slice(0, 20).map(record => ({sessionId: record.snapshot.id, receivedAt: new Date(record.receivedAt).toISOString(), kind: record.kind, revision: record.snapshot.revision, visibleSeconds: record.snapshot.visibleTenths / 10, locale: record.snapshot.locale, edition: record.snapshot.edition, actions: record.snapshot.actions, country: record.country ?? null, device: record.device ?? null, referrerHost: record.referrerHost ?? null})),
}, null, 2));
