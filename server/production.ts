import { createServer, type ServerResponse } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { diagnosisHandler } from './diagnose';

const host = process.env.ATLAS_HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '8080');
if (!['127.0.0.1', '0.0.0.0', '::1'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid ATLAS_HOST or PORT');
}

// Load only build artifacts at startup. Request paths are never filesystem paths.
const root = new URL('../dist/', import.meta.url);
const types: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2',
};
const files = new Map<string, { body: Buffer; type: string; cache: string }>();
async function asset(path: string, cache: string) {
  const type = types[path.split('.').at(-1) ?? ''];
  if (type) files.set(`/${path}`, { body: await readFile(new URL(path, root)), type, cache });
}
await asset('index.html', 'no-cache');
for (const dir of ['assets', 'fonts']) {
  for (const entry of await readdir(fileURLToPath(new URL(`${dir}/`, root)), { withFileTypes: true })) {
    if (entry.isFile() && /^[\w.-]+$/.test(entry.name)) {
      await asset(`${dir}/${entry.name}`, dir === 'assets' ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
  }
}
files.set('/', files.get('/index.html')!);

const diagnose = diagnosisHandler(); // No experimental provider in this entrypoint.
let active = 0;
let tokens = 60;
let last = performance.now();
let draining = false;
function error(res: ServerResponse, status: number, code: string) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: code }));
}
const server = createServer({ requestTimeout: 5000, headersTimeout: 3000, keepAliveTimeout: 2000, connectionsCheckingInterval: 1000, maxHeaderSize: 8192 }, async (req, res) => {
  const path = req.url?.split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (draining && path !== '/api/healthz') return error(res, 503, 'draining');
  if (path === '/api/diagnose') {
    const started = performance.now();
    res.once('close', () => console.info(JSON.stringify({ event: 'diagnosis', status: res.writableFinished ? res.statusCode : null, elapsedMs: Math.round(performance.now() - started) })));
    if (req.headers['sec-fetch-site'] === 'cross-site') return error(res, 403, 'cross-site');
    tokens = Math.min(60, tokens + (started - last) / 100);
    last = started;
    if (tokens < 1 || active >= 16) {
      res.setHeader('Retry-After', '1');
      res.setHeader('Connection', 'close');
      return error(res, 429, 'busy');
    }
    tokens--;
    active++;
    res.once('close', () => { active--; });
  }
  try {
    await diagnose(req, res, () => {
      const file = path && files.get(path);
      if (!file) return error(res, 404, 'not-found');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return error(res, 405, 'method');
      }
      res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': file.cache, 'Content-Length': file.body.length });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    });
  } catch {
    if (!res.headersSent && !res.destroyed) error(res, 500, 'internal');
    else if (!res.writableEnded) res.destroy();
  }
});
server.maxConnections = 128;
server.listen(port, host, () => console.info(JSON.stringify({ event: 'listening', host, port })));
function shutdown() {
  if (draining) return;
  draining = true;
  server.close();
  setTimeout(() => server.closeAllConnections(), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
