import { createServer, request } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diagnosisHandler } from '../server/diagnose';
import { assessScenario, diagnosisPath, isDiagnosisResponse } from './diagnosis-contract';
import { scenarios } from './engine';

const handleDiagnosis = diagnosisHandler();
const server = createServer((req, res) => {
  void handleDiagnosis(req, res, () => { res.writeHead(404).end(); });
});
let url: URL;
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = new URL(diagnosisPath, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

function post(body: string, contentType = 'application/json') {
  return fetch(url, { method: 'POST', body, headers: { 'Content-Type': contentType } });
}

describe('diagnosis HTTP boundary', () => {
  it.each(scenarios)('returns reproducible, source-linked evidence for %s', async scenario => {
    const expected = assessScenario({ scenario });
    const response = await post(JSON.stringify({ scenario }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const value = await response.json();
    expect(isDiagnosisResponse(value, expected)).toBe(true);
    expect(value.result.fallbackReason).toBe('disabled');
    expect(value.result.diagnosis.mode).toBe('rule-based');
    expect(value.result.diagnosis.evidenceIds).toEqual(value.result.evidence.map((item: { id: string }) => item.id));
  });

  it.each(['null', '[]', '{}', '{', '{"scenario":"live"}', '{"scenario":["errors"]}',
    '{"scenario":"errors","prompt":"private input"}', '{"scenario":"errors","samples":[]}'])(
    'rejects invalid JSON or fields without echoing input (%#)', async input => {
      const response = await post(input);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'invalid-request' });
    });

  it('restricts the method, media type and path', async () => {
    const response = await fetch(url);
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
    expect((await post('{}', 'text/plain')).status).toBe(415);
    expect((await fetch(new URL('/api/other', url))).status).toBe(404);
  });

  it('enforces the byte limit even on a chunked upload', async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, res => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.write(' '.repeat(200));
      req.end(' '.repeat(57));
    });
    expect(status).toBe(413);
  });
});
