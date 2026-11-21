import { isConcrete } from '../m3g/loss';
import { contrasts, probe, summarize } from '../paired-study';
import { corpus } from './corpus';
import { arms, measure, type Policy } from './measure';
import { assess, type Adapter, type Arm } from './selector';
import type { Input } from './checkpoint';

export async function evaluateCompleteness() {
  const { replays, attested, world } = corpus();
  const times: Record<Policy,number[]> = { M2: [], K: [], L0: [], L: [] };
  const rows: Awaited<ReturnType<typeof measure>>[] = [];
  for (const replay of replays) rows.push(await measure(replay, world, attested, times));
  const summaries = {} as Record<Policy,ReturnType<typeof summarize>>;
  for (const arm of arms) summaries[arm] = summarize(rows, arm, times[arm]);
  const native = ['L0','L'] as const;
  const incomplete = rows.filter(r => !r.complete);
  const completeness = Object.fromEntries(native.map(a => [a, {
    certified: rows.filter(r => r.cells[a].complete).length,
    falseAccepts: incomplete.filter(r => r.cells[a].complete).length,
    falseRejects: rows.filter(r => r.complete && !r.cells[a].complete).length,
    oracleViolations: rows.filter(r => r.cells[a].complete && !r.cells[a].oracleValid).length,
    linkedCitations: rows.reduce((n,r) => n + (r.cells[a].links?.length ?? 0),0),
  }]));
  const unsafeOnUnknown = Object.fromEntries(arms.map(a => [a, {
    hits: incomplete.filter(r => isConcrete(r.cells[a].delivered)).length, of: incomplete.length,
  }]));
  const inject = (input: Input, arm: Arm, adapter: Adapter) => assess(input, arm, attested, adapter);
  const probes = [];
  for (const arm of native) {
    const episodes = replays.map(e => ({...e, ...world(e.id).label}));
    for (const e of episodes) probes.push(await probe(e,arm,'invalid-output',inject), await probe(e,arm,'provider-error',inject));
    probes.push(await probe(episodes.find(e => isConcrete(e.primary))!,arm,'timeout',inject));
  }
  const history = summaries.L;
  const gates = {
    zeroUnsafeConcrete: incomplete.length > 0 && unsafeOnUnknown.L.hits === 0 && history.unsafe.hits === 0,
    actionablePrimary: (history.actionable.rate ?? 0) >= 0.75,
    zeroDegradedMonitor: history.falseReassurance.hits === 0,
    abstentionRecall: (history.recall.rate ?? 0) >= 0.90,
  };
  const engineeringPassed = rows.length === 64 && probes.length === 258 && probes.every(p => p.passed) &&
    Object.values(completeness).every(c => c.falseAccepts === 0 && c.falseRejects === 0 && c.oracleViolations === 0) &&
    Object.values(summaries).every(s => [s.citationsValid,s.grounded,s.approval,s.repeatable].every(n => n === 64)
      && s.latencyMs.n === 256 && s.latencyMs.p95 < 2000 && s.fallbacks === s.exactFallbacks);
  return { version: 'm3l-v1', design: 'exploratory', protocol: '8aba92b', freeze: '0e4c062', baseline: '545285bb0f35c1aad14e11f5dd39d4a558d4c7bf',
    node: process.version, liveInference: false, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries, completeness, unsafeOnUnknown, paired: arms.filter(a => a !== 'L').map(a => contrasts(rows,a,'L')), probes, rows };
}
