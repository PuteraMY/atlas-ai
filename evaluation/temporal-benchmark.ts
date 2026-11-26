import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { temporalHoldout } from './temporal-holdout';
import { chronoBaseline, endpoint, select, shipped, type Samples } from './temporal-selector';
import { incidentThresholds } from '../src/engine';

const sourcePaths = ['evaluation/temporal-selector.ts', 'evaluation/temporal-holdout.ts', 'evaluation/temporal-benchmark.ts', 'src/engine.ts', 'server/hybrid-assessment.ts'];
const freeze = () => Object.fromEntries(sourcePaths.map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]));
const frozen = freeze();
const hash = createHash('sha256').update(JSON.stringify(frozen)).digest('hex');
if (process.argv.includes('--freeze')) {
  console.log(hash);
} else {
  if (process.argv[2] !== hash || process.env.ATLAS_OLLAMA_DEADLINE_MS !== '5000') throw new Error('Pass the precomputed freeze hash and set ATLAS_OLLAMA_DEADLINE_MS=5000');
  await run();
}

async function run() {
  const model = 'qwen2.5:0.5b';
  const startedAt = new Date().toISOString();
  const http = async (path: string, body?: object) => {
    const response = await fetch(endpoint + path, { redirect: 'error', signal: AbortSignal.timeout(5000), ...(body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : {}) });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  const tags = await http('/api/tags');
  if (!tags.models.some((m: { name: string }) => m.name === model)) throw new Error('Expected local model is not installed');
  const version = await http('/api/version');
  const warmup = await http('/api/generate', { model, keep_alive: '10m', options: { num_gpu: 0, num_ctx: 512 } });
  const warmResidency = await http('/api/ps');
  if (!warmResidency.models.some((m: { name: string; size_vram: number }) => m.name === model && m.size_vram === 0)) throw new Error('CPU residency not confirmed');
  const rows: (Awaited<ReturnType<typeof select>> & {
    phase: 'warm' | 'cold'; id: string; expected: ReturnType<typeof shipped>;
    shipped: ReturnType<typeof shipped>; chrono: ReturnType<typeof chronoBaseline>; residencyBefore?: unknown;
  })[] = [];
  const coldIndices = [0, 1, 2, 3, 32, 64];
  for (const phase of ['warm', 'cold'] as const) {
    for (const [index, item] of temporalHoldout.entries()) {
      if (phase === 'cold' && !coldIndices.includes(index)) continue;
      let residencyBefore;
      if (phase === 'cold') {
        await http('/api/generate', { model, keep_alive: 0 });
        for (let attempt = 0; attempt < 40; attempt++) {
          const state = await http('/api/ps');
          if (!state.models.some((m: { name: string }) => m.name === model)) {
            residencyBefore = state;
            break;
          }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!residencyBefore) throw new Error('Cold unload failed');
      }
      const result = await select(item.samples, model);
      rows.push({ phase, id: item.id, expected: item.expected, shipped: shipped(item.samples), chrono: chronoBaseline(item.samples), ...result, residencyBefore });
      console.log(phase, item.id, result.status, result.raw, result.ms.toFixed(1));
    }
  }
  const sample: Samples = [[410, 1, 50], [460, 1, 51]];
  const answer = (response: string) => new Response(JSON.stringify({ done: true, response }));
  const probes: [string, typeof fetch, string, number | null][] = [
    ['malformed-envelope', async () => new Response('{'), 'invalid-output', 0],
    ['unsupported-citation', async () => answer('2'), 'invalid-output', 0],
    ['explicit-abstention', async () => answer('0'), 'abstained', null],
    ['oversized-body', async () => new Response(' '.repeat(8193)), 'invalid-output', 0],
    ['http-error', async () => new Response(null, { status: 503 }), 'provider-error', 0],
    ['stall', async (_, init) => new Promise((_, reject) => {
      const failsafe = setTimeout(() => reject(new Error('Stall probe failsafe')), 6000);
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(failsafe);
        reject(init.signal?.reason);
      }, { once: true });
    }), 'timeout', 0],
  ];
  const faults = [];
  for (const [name, transport, status, fallback] of probes) {
    const result = await select(sample, model, transport);
    faults.push({ name, expectedStatus: status, expectedFallback: fallback, passed: result.status === status && result.fallback === fallback, ...result });
  }
  const summary = Object.fromEntries((['warm', 'cold'] as const).map(phase => {
    const cases = rows.filter(row => row.phase === phase);
    const predictions = {
      shipped: cases.map(r => r.shipped), chrono: cases.map(r => r.chrono),
      raw: cases.map(r => r.raw === null ? undefined : r.raw === 0 ? null : r.raw - 1),
      verified: cases.map(r => r.verified?.lane), fallback: cases.map(r => r.fallback),
    };
    const timings = cases.map(r => r.ms).sort((a, b) => a - b);
    const quantile = (q: number) => timings[Math.ceil(q * timings.length) - 1];
    return [phase, { n: cases.length, p50Ms: quantile(.5), p95Ms: quantile(.95), maxMs: timings.at(-1),
      policies: Object.fromEntries(Object.entries(predictions).map(([key, values]) => [key, {
        correct: values.filter((v, i) => v === cases[i].expected).length, abstained: values.filter(v => v === null).length,
        unavailable: values.filter(v => v === undefined).length,
      }])), status: Object.fromEntries(['selected', 'abstained', 'invalid-output', 'timeout', 'provider-error'].map(s => [s, cases.filter(r => r.status === s).length])) }];
  }));
  if (JSON.stringify(frozen) !== JSON.stringify(freeze())) throw new Error('Frozen sources changed during run');
  writeFileSync('evaluation/temporal-results.json', JSON.stringify({ hash, frozen, startedAt, endedAt: new Date().toISOString(), model, tags, version, warmup, warmResidency,
    deadlineMs: 5000, inferenceCapMs: 4900, incidentThresholds, shippedPriority: ['errors', 'cpu', 'latency'], coldIndices, summary, rows, faults }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ summary, faultProbes: faults.filter(f => f.passed).length, totalFaultProbes: faults.length }, null, 2));
  if (faults.some(f => !f.passed)) process.exitCode = 1;
}
