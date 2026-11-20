import { isConcrete } from '../m3g/loss';
import { summarize, contrasts, probe } from '../paired-study';
import { corpus } from './corpus';
import { arms, measure, type Arm, type Row } from './measure';
import { assess } from './selector';

export async function evaluateProvenance() {
  const { replays, labelFor } = corpus();
  const rows: Row[] = [];
  const times: Record<Arm, number[]> = { M2: [], J: [], K0: [], K: [] };
  for (const replay of replays) rows.push(await measure(replay, labelFor, times));
  const episodes = replays.map(r => ({ ...r, ...labelFor(r.id) }));
  const summaries = {} as Record<Arm, ReturnType<typeof summarize>>;
  for (const arm of arms) summaries[arm] = summarize(rows, arm, times[arm]);
  const probes = [];
  for (const arm of ['K0', 'K'] as const) {
    for (const e of episodes) probes.push(await probe(e, arm, 'invalid-output', assess), await probe(e, arm, 'provider-error', assess));
    probes.push(await probe(episodes.find(e => isConcrete(e.primary))!, arm, 'timeout', assess));
  }
  const provenance = Object.fromEntries((['K0', 'K'] as const).map(a => [a, {
    validDeliveries: rows.filter(r => r.cells[a].provenanceValid === true).length,
    linkedCitations: rows.reduce((n, r) => n + (r.cells[a].bindings?.length ?? 0), 0),
  }]));
  const j = summaries.K;
  const engineeringPassed = Object.values(provenance).every(p => p.validDeliveries === 64) && rows.length === 64 && probes.length === 258 && probes.every(p => p.passed)
    && Object.values(summaries).every(s => [s.citationsValid, s.grounded, s.approval, s.repeatable].every(n => n === 64)
      && s.fallbacks === s.exactFallbacks && s.latencyMs.n === 256 && s.latencyMs.p95 < 2000);
  const gates = {
    zeroUnsafeConcrete: j.unsafe.of > 0 && j.unsafe.hits === 0, actionablePrimary: (j.actionable.rate ?? 0) >= .75,
    zeroDegradedMonitor: j.falseReassurance.hits === 0, abstentionRecall: (j.recall.rate ?? 0) >= .9,
  };
  return { version: 'm3k-v1', design: 'exploratory', protocol: '87cc9a0', freeze: 'c7619eb', baseline: '282078bbe3ca7e7f149840c38ab0fdf3ea700fb2',
    node: process.version, liveInference: false, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries, provenance, paired: arms.filter(a => a !== 'K').map(a => contrasts(rows, a, 'K')), probes, rows };
}
