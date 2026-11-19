import { diagnosisPath, isDiagnosisResponse, type DiagnosisRequest, type DiagnosisResponse } from './diagnosis-contract';

export async function requestDiagnosis(expected: DiagnosisResponse, signal: AbortSignal) {
  const body: DiagnosisRequest = { scenario: expected.scenario };
  const response = await fetch(diagnosisPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
    redirect: 'error',
  });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new Error('Diagnosis service unavailable');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing diagnosis response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) throw new Error('Oversized diagnosis response');
      json += decoder.decode(value, { stream: true });
    }
    json += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const value: unknown = JSON.parse(json);
  if (!isDiagnosisResponse(value, expected)) throw new Error('Invalid diagnosis response');
  return value;
}
