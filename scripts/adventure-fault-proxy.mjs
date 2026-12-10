#!/usr/bin/env node

/**
 * Loopback-only fault proxy for the Adventure browser acceptance checks.
 * Usage: node scripts/adventure-fault-proxy.mjs [model|textures|details|timeout|webgl|none]
 * Upstream: http://127.0.0.1:8790  Proxy: http://127.0.0.1:8791
 * Runtime mode can be changed with GET /__fault/mode?value=<mode>.
 */
import http from 'node:http';
import {URL} from 'node:url';

const HOST = '127.0.0.1';
const PORT = 8791;
const UPSTREAM = {host: HOST, port: 8790};
const MODES = new Set(['model', 'textures', 'details', 'timeout', 'webgl', 'none']);
const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const MODEL_PATH = '/models/adventure/explorer.glb';
let mode = MODES.has(process.argv[2]) ? process.argv[2] : 'none';

function log(message) {
  process.stdout.write(`[fault-proxy] ${message}\n`);
}

function help() {
  process.stdout.write(`Adventure fault proxy\n\n` +
    `  node scripts/adventure-fault-proxy.mjs [model|textures|details|timeout|webgl|none]\n` +
    `  GET /__fault/mode?value=model|textures|details|timeout|webgl|none\n\n` +
    `  model:    /models/adventure/explorer.glb -> 503\n` +
    `  textures: /textures/* -> 503 (including HDR)\n` +
    `  details:  scanned rocks and alpine maps -> 503\n` +
    `  timeout:  model request waits 28s, then -> 504\n` +
    `  webgl:    HTML disables webgl/webgl2 canvas contexts\n` +
    `  none:     normal proxying\n`);
}

function cleanHeaders(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP_HEADERS.has(name.toLowerCase())));
}

const WEBGL_DISABLE_SCRIPT = '<script>(function(){var p=HTMLCanvasElement.prototype,g=p.getContext;p.getContext=function(t){return t===\'webgl\'||t===\'webgl2\'||t===\'experimental-webgl\'?null:g.apply(this,arguments)}})();</script>';

function injectWebglDisable(body) {
  const html = body.toString('utf8');
  const head = html.search(/<head(?:\s[^>]*)?>/i);
  if (head >= 0) {
    const end = html.indexOf('>', head) + 1;
    return Buffer.from(`${html.slice(0, end)}${WEBGL_DISABLE_SCRIPT}${html.slice(end)}`);
  }
  const script = html.search(/<script(?:\s[^>]*)?>/i);
  if (script >= 0) return Buffer.from(`${html.slice(0, script)}${WEBGL_DISABLE_SCRIPT}${html.slice(script)}`);
  return Buffer.from(`${WEBGL_DISABLE_SCRIPT}${html}`);
}

function isFaultTarget(pathname) {
  if (mode === 'model') return pathname === MODEL_PATH;
  if (mode === 'details') return pathname.startsWith('/models/adventure/rock-scans/') || pathname.startsWith('/textures/alpine-ground/');
  if (mode === 'textures') return pathname.startsWith('/textures/');
  return false;
}

function fail(res, status, message) {
  res.writeHead(status, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store'});
  res.end(`${message}\n`);
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  help();
  process.exit(0);
}

const server = http.createServer((req, res) => {
  const requestUrl = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  if (requestUrl.pathname === '/__fault/help') { help(); res.writeHead(200, {'content-type': 'text/plain; charset=utf-8'}); res.end('ok\n'); return; }
  if (requestUrl.pathname === '/__fault/mode') {
    const requested = requestUrl.searchParams.get('value') ?? '';
    if (!MODES.has(requested)) { fail(res, 400, 'mode must be model, textures, details, timeout, webgl, or none'); return; }
    mode = requested;
    log(`mode=${mode}`);
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
    res.end(JSON.stringify({mode}));
    return;
  }

  const pathname = requestUrl.pathname;
  if (isFaultTarget(pathname)) {
    log(`${mode} ${req.method} ${pathname}`);
    fail(res, 503, `Injected ${mode} failure`);
    return;
  }
  if (mode === 'timeout' && pathname === MODEL_PATH) {
    log(`timeout ${req.method} ${pathname}`);
    const timer = setTimeout(() => {
      if (!res.writableEnded) fail(res, 504, 'Injected model timeout');
    }, 28000);
    req.on('aborted', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    return;
  }

  const upstream = http.request({
    ...UPSTREAM,
    method: req.method,
    path: `${pathname}${requestUrl.search}`,
    headers: {...cleanHeaders(req.headers), host: `${HOST}:${UPSTREAM.port}`, 'accept-encoding': 'identity'},
  }, upstreamRes => {
    const headers = cleanHeaders(upstreamRes.headers);
    const contentType = String(headers['content-type'] ?? '').toLowerCase();
    const inject = mode === 'webgl' && req.method !== 'HEAD' && contentType.includes('text/html');
    if (!inject) {
      res.writeHead(upstreamRes.statusCode ?? 502, headers);
      upstreamRes.on('error', error => { if (!res.writableEnded) res.destroy(error); });
      upstreamRes.pipe(res);
      return;
    }
    const chunks = [];
    upstreamRes.on('data', chunk => chunks.push(chunk));
    upstreamRes.on('error', error => { if (!res.writableEnded) res.destroy(error); });
    upstreamRes.on('end', () => {
      const body = injectWebglDisable(Buffer.concat(chunks));
      delete headers['content-length'];
      delete headers['content-encoding'];
      delete headers.etag;
      headers['cache-control'] = 'no-store';
      headers['content-length'] = String(body.length);
      res.writeHead(upstreamRes.statusCode ?? 502, headers);
      res.end(body);
    });
  });
  upstream.on('error', error => {
    if (!res.headersSent) fail(res, 502, `Upstream unavailable: ${error.code ?? 'error'}`);
    else res.destroy(error);
  });
  req.on('aborted', () => upstream.destroy());
  res.on('close', () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
});

server.on('error', error => { log(`server error: ${error.message}`); process.exitCode = 1; });
server.listen(PORT, HOST, () => log(`listening http://${HOST}:${PORT} -> http://${HOST}:${UPSTREAM.port}, mode=${mode}`));
