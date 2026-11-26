import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SelectCheck } from './assessment';
import { assess } from './hybrid-assessment';
import { diagnosisPath, isDiagnosisRequest, type DiagnosisError, type DiagnosisResponse } from '../src/diagnosis-contract';

const maxBytes = 256;

function reply(res: ServerResponse, status: number, body: DiagnosisResponse | DiagnosisError) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function diagnosisHandler(selectCheck?: SelectCheck) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== diagnosisPath) return next();
    const startedAt = performance.now();
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return reply(res, 405, { error: 'method' });
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply(res, 415, { error: 'media-type' });
    }

    // Count actual bytes so chunked bodies cannot bypass the limit.
    const chunks: Buffer[] = [];
    let size = 0;
    let input: unknown;
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBytes) {
          req.resume();
          return reply(res, 413, { error: 'too-large' });
        }
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      if (!res.destroyed) reply(res, 400, { error: 'invalid-request' });
      return;
    }
    if (!isDiagnosisRequest(input)) return reply(res, 400, { error: 'invalid-request' });
    const client = new AbortController();
    const disconnect = () => client.abort();
    res.once('close', disconnect);
    try {
      if (res.destroyed) return;
      const response = await assess(input, selectCheck, client.signal, startedAt);
      if (!res.destroyed) reply(res, 200, response);
    } finally {
      res.off('close', disconnect);
    }
  };
}
