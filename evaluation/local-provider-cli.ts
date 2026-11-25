import { assessRuntime as assess } from '../server/runtime-assessment';
import { configuredInferenceDeadline, configuredLocalProvider, warmLocalModel } from '../server/local-provider';
import { scenarios } from '../src/engine';
import { latencySummary } from './harness';
import { grade } from './rubric';

const model = process.env.ATLAS_OLLAMA_MODEL;
const adapter = configuredLocalProvider(false);
if (!adapter || !model) throw new Error('Enable the local-only provider before running this benchmark');
const deadlineMs = configuredInferenceDeadline();
const warmStart = performance.now();
const warmed = await warmLocalModel(model);
const warmupMs = performance.now() - warmStart;
type Result = Awaited<ReturnType<typeof assess>>;
const rows: (ReturnType<typeof grade> & {
  scenario: Result['scenario']; pair: number; arm: string; elapsedMs: number;
  selection: NonNullable<Result['selection']> | null; reason: Result['result']['fallbackReason'];
})[] = [];
for (const scenario of scenarios) {
  for (let pair = 0; pair < 3; pair++) {
    const arms = pair % 2 ? ['local-provider', 'rules'] : ['rules', 'local-provider'];
    for (const arm of arms) {
      const start = performance.now();
      const response = await assess({ scenario }, arm === 'rules' ? undefined : adapter, deadlineMs);
      rows.push({ scenario, pair, arm, elapsedMs: performance.now() - start, ...grade(scenario, response),
        selection: response.selection ?? null, reason: response.result.fallbackReason });
    }
  }
}
const summary = ['rules', 'local-provider'].map(arm => {
  const runs = rows.filter(row => row.arm === arm);
  const accepted = runs.filter(row => row.selection);
  return { arm, samples: runs.length, relevant: runs.filter(row => row.relevant).length,
    grounded: runs.filter(row => row.grounded).length, acceptedSelections: accepted.length,
    acceptedRelevant: accepted.filter(row => row.relevant).length,
    acceptedGrounded: accepted.filter(row => row.grounded).length,
    fallbacks: runs.reduce<Record<string, number>>((counts, { reason }) => {
      counts[reason] = (counts[reason] ?? 0) + 1;
      return counts;
    }, {}), latency: latencySummary(runs.map(row => row.elapsedMs)) };
});
console.log(JSON.stringify({ model, node: process.version, deadlineMs, warmed, warmupMs, rows, summary }, null, 2));
if (!rows.some(row => row.selection) || rows.some(row => !row.contractValid || !row.grounded)) process.exitCode = 1;
