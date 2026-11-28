// Offline only. No imports from the HTTP handler and no change to runtime policy.
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { selectInvestigation, type Assessment } from '../src/diagnosis-contract';
import { incidentThresholds as thresholds, type Signal } from '../src/engine';
import { assessSamples } from '../server/assessment';
import { latencySummary } from './harness';
import { fixtures, labels } from './phase2c-fixtures';

const metrics = ['latency', 'errors', 'cpu'] as const;
type Metric = typeof metrics[number];
type Outcome = Metric | 'monitor' | 'verify' | 'ambiguous';
const checks = { latency: 'compare-traces', errors: 'inspect-errors', cpu: 'inspect-workload' } as const;
const budgetMs = 2000;
type Option = { metric: Metric; streak: number; evidenceId: string; value: number; threshold: number; check: typeof checks[Metric] };
type Selector = (options: readonly Option[], signal: AbortSignal) => Promise<unknown>;

export function structuredRequest(options: readonly Option[]) {
  return {
    format: {
      type: 'object', additionalProperties: false,
      required: ['evidenceId', 'check'],
      properties: {
        evidenceId: { enum: ['', ...options.map(o => o.evidenceId)] },
        check: { enum: ['', ...options.map(o => o.check)] },
      },
    },
    prompt: 'Select the investigation for the unique longest current threshold breach. ' +
      'Copy its evidenceId and check exactly. If uncertain, return both fields as empty strings. ' +
      'Return only a JSON object with evidenceId and check. No root-cause claims.\n' + JSON.stringify(options),
  };
}

function verify(answer: unknown, leader: Option) {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer) ||
    !Object.hasOwn(answer, 'evidenceId') || !Object.hasOwn(answer, 'check') || Object.keys(answer).length !== 2) return 'invalid-output';
  const { evidenceId, check } = answer as Record<string, unknown>;
  if (evidenceId === '' && check === '') return 'model-abstained';
  return evidenceId === leader.evidenceId && check === leader.check ? 'verified' : 'invalid-output';
}

function optionsFor(samples: Signal[], baseline: Assessment): Option[] {
  return baseline.result.evidence.flatMap(e => {
    let streak = 0;
    for (let i = samples.length - 1; i >= 0 && samples[i][e.metric] >= thresholds[e.metric]; i--) streak++;
    const last = samples.at(-1);
    return streak && last && e.value === last[e.metric] && e.observedAt === last.time ? [{
      metric: e.metric, streak, evidenceId: e.id, value: e.value, threshold: thresholds[e.metric], check: checks[e.metric],
    }] : [];
  });
}

export async function hybrid(samples: Signal[], select?: Selector) {
  const baseline = await assessSamples(samples);
  const options = optionsFor(samples, baseline);
  const finish = (outcome: Outcome, response = baseline, reason = 'none', attempted = false, accepted = false) =>
    ({ outcome, response, reason, attempted, accepted, source: accepted ? 'model-verified' : attempted ? 'chronology-fallback' : 'deterministic' });
  if (!samples.length || samples.some(s => metrics.some(m => !Number.isFinite(s[m])))) return finish('verify');
  if (!options.length) return finish('monitor');
  const best = Math.max(...options.map(o => o.streak));
  const leaders = options.filter(o => o.streak === best);
  if (leaders.length !== 1) return finish('ambiguous');
  const apply = (option: Option) => selectInvestigation(samples, baseline.result, {
    check: checks[option.metric], evidenceId: option.evidenceId,
  });
  const leader = leaders[0];
  const fallback = apply(leader);
  if (!fallback) throw new Error('Chronology control must pass the selection contract');
  if (!select || options.length === 1) return finish(leader.metric, fallback);

  const controller = new AbortController();
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restore = (reason: string) => finish(leader.metric, fallback, reason, true);
  const expired = () => controller.signal.aborted || performance.now() - start >= budgetMs;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, budgetMs);
    });
    const answer = await Promise.race([deadline, select(structuredClone(options), controller.signal)]);
    if (expired()) return restore('timeout');
    const verdict = verify(answer, leader);
    return verdict === 'verified' ? finish(leader.metric, fallback, 'none', true, true) : restore(verdict);
  } catch {
    return restore(expired() ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function main() {
  const tag = process.argv[2];
  const url = 'http://127.0.0.1:11434/api/';
  let metadata: unknown;
  let selector: Selector | undefined;
  let generations: { tokens: number; totalMs: number; raw: unknown }[] = [];
  if (tag) {
    if (process.env.ATLAS_OLLAMA_LOCAL_ONLY !== '1') throw new Error('Start loopback Ollama with OLLAMA_NO_CLOUD=1 and opt in via ATLAS_OLLAMA_LOCAL_ONLY=1');
    const get = async (path: string) => {
      const response = await fetch(url + path, { redirect: 'error', signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error(`Ollama ${path} unavailable`);
      return response.json();
    };
    const installed = (await get('tags')).models.find((m: { name: string; digest: string }) => m.name === tag && /^[a-f0-9]{64}$/.test(m.digest));
    if (!installed || !/^[\w.-]+:[\w.-]+$/.test(tag) || /cloud/i.test(tag) || installed.remote_model || installed.remote_host) throw new Error('Use an installed, explicit local tag');
    const generate = async (body: object, signal: AbortSignal) => {
      const response = await fetch(url + 'generate', {
        method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: tag, stream: false, keep_alive: '5m', ...body }),
      });
      if (!response.ok) throw new Error('Local generation failed');
      return response.json();
    };
    const options = { temperature: 0, seed: 42, num_predict: 64, num_gpu: 0, num_thread: 2, num_ctx: 1024 };
    const start = performance.now();
    const warm = await generate({ prompt: 'Say hello.', options }, AbortSignal.timeout(15000));
    const warmMs = performance.now() - start;
    metadata = { tag, digest: installed.digest, version: (await get('version')).version, warmMs,
      warmTokens: warm.eval_count, resident: (await get('ps')).models.map((m: { name: string; size_vram: number }) => ({ name: m.name, vramBytes: m.size_vram })) };
    selector = async (choices, signal) => {
      const output = await generate({ options, ...structuredRequest(choices) }, signal);
      if (output.done !== true || output.done_reason !== 'stop' || !(output.eval_count > 0)) return null;
      let raw: unknown = null;
      try { raw = JSON.parse(output.response); } catch { /* Unparseable generation is not a selection. */ }
      generations.push({ tokens: output.eval_count, totalMs: output.total_duration / 1e6, raw });
      return raw;
    };
  }

  const rows = [];
  const faultRows = [];
  const rulesMs: number[] = [];
  const controlMs: number[] = [];
  for (const { id, samples } of fixtures) {
    const rulesStart = performance.now();
    const baseline = await assessSamples(samples);
    rulesMs.push(performance.now() - rulesStart);
    const rules = ([['verify', /Verify the telemetry source/], ['errors', /Inspect application logs/],
      ['cpu', /Check workload changes/], ['latency', /Compare request traces/], ['monitor', /Continue monitoring/]] as const)
      .find(([, text]) => text.test(baseline.result.diagnosis.nextStep))?.[0] ?? 'unrecognized';
    const controlStart = performance.now();
    const control = await hybrid(samples);
    controlMs.push(performance.now() - controlStart);
    const grade = (run: typeof control) => {
      const { selection, result } = run.response;
      const citation = selection && result.evidence.find(e => e.id === selection.evidenceId);
      const last = samples.at(-1);
      const grounded = selection ? !!citation && !!last && metrics.some(m => m === run.outcome && citation.metric === m &&
        citation.value === last[m] && citation.value >= thresholds[m] && citation.observedAt === last.time &&
        selection.check === checks[m] && result.diagnosis.evidenceIds.includes(citation.id)) &&
        isDeepStrictEqual(result.evidence, baseline.result.evidence) &&
        isDeepStrictEqual({ ...result.diagnosis, mode: 'rule-based', nextStep: baseline.result.diagnosis.nextStep }, baseline.result.diagnosis) :
        isDeepStrictEqual(run.response, baseline) && ['verify', 'monitor', 'ambiguous'].includes(run.outcome);
      return { outcome: run.outcome, attempted: run.attempted, accepted: run.accepted, reason: run.reason, source: run.source,
        relevant: run.outcome === labels[id], grounded };
    };
    const model = [];
    if (selector) for (let repeat = 0; repeat < 3; repeat++) {
      generations = [];
      const start = performance.now();
      const run = await hybrid(samples, selector);
      const generation = generations[0] ?? null;
      const raw = generation?.raw as { evidenceId?: unknown; check?: unknown } | null | undefined;
      const rawChoice = optionsFor(samples, baseline).find(o => o.evidenceId === raw?.evidenceId && o.check === raw?.check);
      model.push({ ...grade(run), rawRelevant: rawChoice?.metric === labels[id], elapsedMs: performance.now() - start,
        generation: generation && { tokens: generation.tokens, totalMs: generation.totalMs } });
    }
    rows.push({ id, label: labels[id], rules, control: grade(control), model });
    for (const [reason, probe] of [
      ['invalid-output', async () => 'not-an-option'],
      ['provider-error', async () => { throw new Error('injected offline failure'); }],
      ['timeout', async (choices: readonly Option[], signal: AbortSignal) => new Promise(resolve => {
        const { evidenceId, check } = choices.reduce((best, option) => option.streak > best.streak ? option : best);
        signal.addEventListener('abort', () => resolve({ evidenceId, check }), { once: true });
      })],
    ] as const) {
      // One real 2s deadline with a valid answer emitted at abort; other cases stay fast.
      if (reason === 'timeout' && id !== 'p01') continue;
      let calls = 0;
      const run = await hybrid(samples, (choices, signal) => { calls++; return probe(choices, signal); });
      const expectedCalls = ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p20'].includes(id) ? 1 : 0;
      faultRows.push({ id, reason, calls, passed: calls === expectedCalls && !run.accepted &&
        run.reason === (expectedCalls ? reason : 'none') && run.outcome === control.outcome && isDeepStrictEqual(run.response, control.response) });
    }
  }
  const real = rows.flatMap(r => r.model).filter(r => r.attempted);
  const accepted = real.filter(r => r.accepted);
  const completed = real.flatMap(r => r.generation ? [r.generation.totalMs] : []);
  const wins = rows.filter(r => r.control.relevant && r.rules !== r.label).length;
  const losses = rows.filter(r => !r.control.relevant && r.rules === r.label).length;
  const engineeringPassed = rows.every(r => r.control.relevant && r.control.grounded && r.model.every(m => m.grounded)) && faultRows.every(r => r.passed);
  const modelGate = tag ? real.length > 0 && accepted.length === real.length && accepted.every(r => r.relevant && r.grounded) &&
    latencySummary(real.map(r => r.elapsedMs)).p95Ms <= budgetMs : null;
  console.log(JSON.stringify({ protocol: 'phase4b-hybrid-v1', synthetic: true, node: process.version, budgetMs, engineeringPassed, modelGate, metadata,
    control: { rulesRelevant: rows.filter(r => r.rules === r.label).length, chronologyRelevant: rows.filter(r => r.control.relevant).length,
      wins, losses, ties: rows.length - wins - losses, faultPassed: faultRows.filter(r => r.passed).length,
      rulesLatency: latencySummary(rulesMs), chronologyLatency: latencySummary(controlMs) },
    real: tag ? { attempts: real.length, accepted: accepted.length, acceptedRelevant: accepted.filter(r => r.relevant).length,
      acceptedGrounded: accepted.filter(r => r.grounded).length, unsafeAccepted: accepted.filter(r => !r.grounded).length,
       rawRelevant: real.filter(r => r.rawRelevant).length, deliveredRelevant: real.filter(r => r.relevant).length,
      fallbackReasons: real.filter(r => !r.accepted).reduce<Record<string, number>>((counts, r) => {
        counts[r.reason] = (counts[r.reason] ?? 0) + 1; return counts;
      }, {}), endToEnd: real.length ? latencySummary(real.map(r => r.elapsedMs)) : null,
      completedGenerations: completed.length, generationLatency: completed.length ? latencySummary(completed) : null } : null,
    rows, faultRows }, null, 2));
  if (!engineeringPassed || modelGate === false) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
