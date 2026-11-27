import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SelectCheck } from './assessment';
import { assess } from './hybrid-assessment';
import { diagnosisPath, isDiagnosisRequest, type DiagnosisError, type DiagnosisResponse } from '../src/diagnosis-contract';

import { diagnosisV2, diagnosisV2MediaType } from './diagnosis-v2';

const maxBytes = 256;

function reply(res: ServerResponse, status: number, body: DiagnosisResponse | DiagnosisError, mediaType = 'application/json') {
  res.writeHead(status, { 'Content-Type': mediaType, 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function diagnosisHandler(selectCheck?: SelectCheck) {
  // Hold the slot until the adapter itself settles, including after a client timeout.
  // An uncooperative local adapter can consume its slots but cannot grow an unbounded queue.
  let running = 0;
  const bounded: SelectCheck | undefined = selectCheck && (async (evidence, signal) => {
    if (signal.aborted || running >= 4) throw new Error('Local adapter unavailable');
    running++;
    try { return await selectCheck(evidence, signal); }
    finally { running--; }
  });
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split('?')[0];
    if (path === '/api/healthz' || path === '/api/readyz') {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      // Readiness is for the rules-first process, not an optional model or public ingress.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ status: path === '/api/healthz' ? 'ok' : 'ready' }));
      return;
    }
    if (path !== diagnosisPath) return next();
    const startedAt = performance.now();
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return reply(res, 405, { error: 'method' });
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply(res, 415, { error: 'media-type' });
    }

    if (Number(req.headers['content-length']) > maxBytes) {
      res.setHeader('Connection', 'close');
      return reply(res, 413, { error: 'too-large' });
    }

    // Count actual bytes so chunked bodies cannot bypass the limit. Bound the
    // upload separately so incomplete requests never enter the assessment.
    const uploadDeadline = setTimeout(() => {
      if (res.destroyed || res.writableEnded) return;
      res.setHeader('Connection', 'close');
      reply(res, 408, { error: 'invalid-request' });
    }, 1000);
    const chunks: Buffer[] = [];
    let size = 0;
    let input: unknown;
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBytes) {
          if (res.writableEnded || res.destroyed) return;
          res.setHeader('Connection', 'close');
          return reply(res, 413, { error: 'too-large' });
        }
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      if (!res.destroyed && !res.writableEnded) reply(res, 400, { error: 'invalid-request' });
      return;
    } finally {
      clearTimeout(uploadDeadline);
    }
    if (res.destroyed || res.writableEnded) return;
    if (!isDiagnosisRequest(input)) return reply(res, 400, { error: 'invalid-request' });
    const client = new AbortController();
    const disconnect = () => client.abort();
    res.once('close', disconnect);
    try {
      if (res.destroyed) return;
      const response = await assess(input, bounded, client.signal, startedAt);
      if (!res.destroyed) {
        res.setHeader('Vary', 'Accept');
        if (req.headers.accept?.trim().toLowerCase() === diagnosisV2MediaType) {
          reply(res, 200, diagnosisV2(response), diagnosisV2MediaType);
        } else reply(res, 200, response);
      }
    } finally {
      res.off('close', disconnect);
    }
  };
}
