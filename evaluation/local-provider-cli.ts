import { assess, inferenceBudgetMs } from '../server/hybrid-assessment';
import { configuredLocalProvider } from '../server/local-provider';
import { scenarios } from '../src/engine';
import { latencySummary } from './harness';
import { grade } from './rubric';

const adapter = configuredLocalProvider();
if (!adapter) throw new Error('Enable the local-only provider before running this benchmark');
const model = process.env.ATLAS_OLLAMA_MODEL;
async function prepare(prompt: string) {
  const start = performance.now();
  const response = await fetch('http://127.0.0.1:11434/api/generate', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt, raw: true, stream: false, keep_alive: '10m',
      options: { num_ctx: 512, num_gpu: 0, num_predict: 4 } }),
  });
  if (!response.ok) throw new Error('Local model preparation failed');
  const data = await response.json();
  if (data.done !== true) throw new Error('Incomplete local model preparation');
  return { elapsedMs: performance.now() - start, loadNs: data.load_duration,
    promptEvalNs: data.prompt_eval_duration, evalNs: data.eval_duration };
}
const preload = await prepare('');
const warmup = await prepare('Read-only triage. 0=abstain. Pick the strongest signal by index.\n1=latency 200/150\nIndex:');
type Result = Awaited<ReturnType<typeof assess>>;
const rows: (ReturnType<typeof grade> & {
  scenario: Result['scenario']; pair: number; arm: string; elapsedMs: number;
  selection: NonNullable<Result['selection']> | null; reason: Result['result']['fallbackReason'];
})[] = [];
const pairs = process.argv.includes('--pilot') ? 1 : 3;
for (const scenario of scenarios) {
  for (let pair = 0; pair < pairs; pair++) {
    const arms = pair % 2 ? ['local-provider', 'rules'] : ['rules', 'local-provider'];
    for (const arm of arms) {
      const start = performance.now();
      const response = await assess({ scenario }, arm === 'rules' ? undefined : adapter);
      rows.push({ scenario, pair, arm, elapsedMs: performance.now() - start, ...grade(scenario, response),
        selection: response.selection ?? null, reason: response.result.fallbackReason });
    }
  }
}
const summary = ['rules', 'local-provider'].map(arm => {
  const runs = rows.filter(row => row.arm === arm);
  return { arm, samples: runs.length, relevant: runs.filter(row => row.relevant).length,
    grounded: runs.filter(row => row.grounded).length, acceptedSelections: runs.filter(row => row.selection).length,
    fallbacks: runs.reduce<Record<string, number>>((counts, { reason }) => {
      counts[reason] = (counts[reason] ?? 0) + 1;
      return counts;
    }, {}), latency: latencySummary(runs.map(row => row.elapsedMs)) };
});
console.log(JSON.stringify({ model: process.env.ATLAS_OLLAMA_MODEL, node: process.version, configuredDeadlineMs: inferenceBudgetMs(), preload, warmup, rows, summary }, null, 2));
if (!rows.some(row => row.selection) || rows.some(row => !row.contractValid || !row.grounded)) process.exitCode = 1;
