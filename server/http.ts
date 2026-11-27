import { createServer, type ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { diagnosisHandler } from './diagnose';

export type BuildFiles = ReadonlyMap<string, { body: Buffer; type: string; cache: string }>;
export function createAppServer(files: BuildFiles, ingressToken?: string, diagnose = diagnosisHandler()) {
  if (ingressToken !== undefined && !/^[a-f0-9]{64}$/.test(ingressToken)) throw new Error('Invalid ingress configuration');
  const tokenDigest = ingressToken ? createHash('sha256').update(ingressToken).digest() : null;
  let active = 0;
  let tokens = 60;
  let last = performance.now();
  let draining = false;
  const principals = new Map<string, { tokens: number; last: number; active: number }>();
  function acquire(key: string, now: number) {
    for (const [name, bucket] of principals) {
      if (bucket.active === 0 && now - bucket.last >= 60_000) principals.delete(name);
    }
    const bucket = principals.get(key) ?? { tokens: 24, last: now, active: 0 };
    if (!principals.has(key) && principals.size >= 256) return;
    tokens = Math.min(60, tokens + (now - last) / 100);
    last = now;
    bucket.tokens = Math.min(24, bucket.tokens + (now - bucket.last) / 250);
    bucket.last = now;
    principals.set(key, bucket);
    if (tokens < 1 || bucket.tokens < 1 || active >= 16 || bucket.active >= 4) return;
    tokens--; bucket.tokens--; active++; bucket.active++;
    return () => { active--; bucket.active--; };
  }
  function error(res: ServerResponse, status: number, code: string) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: code }));
  }
  const server = createServer({ requestTimeout: 5000, headersTimeout: 3000, keepAliveTimeout: 2000, connectionsCheckingInterval: 1000, maxHeaderSize: 8192 }, async (req, res) => {
    const path = req.url?.split('?')[0];
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const identity = req.headers['x-atlas-principal'];
    if (tokenDigest) {
      const token = req.headers['x-atlas-ingress-token'];
      if (typeof token !== 'string' || !timingSafeEqual(createHash('sha256').update(token).digest(), tokenDigest)
        || typeof identity !== 'string' || !/^[\w.-]{1,64}$/.test(identity)) {
        res.setHeader('Connection', 'close');
        return error(res, 403, 'ingress-required');
      }
    }
    if (draining && path !== '/api/healthz') {
      res.setHeader('Connection', 'close');
      return error(res, 503, 'draining');
    }
    if (path === '/api/diagnose') {
      const started = performance.now();
      res.once('close', () => console.info(JSON.stringify({ event: 'diagnosis', status: res.writableFinished ? res.statusCode : null, elapsedMs: Math.round(performance.now() - started) })));
      if (req.headers['sec-fetch-site'] === 'cross-site') return error(res, 403, 'cross-site');
      const key = tokenDigest ? String(identity) : req.socket.remoteAddress ?? 'local';
      const release = acquire(key, started);
      if (!release) {
        res.setHeader('Retry-After', '1');
        res.setHeader('Connection', 'close');
        return error(res, 429, 'busy');
      }
      res.once('close', release);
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

  function shutdown() {
    if (draining) return;
    draining = true;
    server.close();
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  }
  return {server, shutdown};
}
