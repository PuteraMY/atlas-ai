import { isConcrete } from '../m3g/loss';
import { summarize, contrasts, probe } from '../paired-study';
import { corpus } from './corpus';
import { arms, measure, type Arm, type Row } from './measure';
import { assess } from './selector';

export async function evaluateTrust() {
  const { replays, labelFor } = corpus();
  const rows: Row[] = [];
  const times: Record<Arm, number[]> = { M2: [], I: [], J0: [], J: [] };
  for (const replay of replays) rows.push(await measure(replay, labelFor, times));
  const episodes = replays.map(r => ({ ...r, ...labelFor(r.id) }));
  const summaries = {} as Record<Arm, ReturnType<typeof summarize>>;
  for (const arm of arms) summaries[arm] = summarize(rows, arm, times[arm]);
  const probes = [];
  for (const arm of ['J0', 'J'] as const) {
    for (const e of episodes) probes.push(await probe(e, arm, 'invalid-output', assess), await probe(e, arm, 'provider-error', assess));
    probes.push(await probe(episodes.find(e => isConcrete(e.primary))!, arm, 'timeout', assess));
  }
  const j = summaries.J;
  const engineeringPassed = rows.length === 64 && probes.length === 258 && probes.every(p => p.passed)
    && Object.values(summaries).every(s => [s.citationsValid, s.grounded, s.approval, s.repeatable].every(n => n === 64)
      && s.fallbacks === s.exactFallbacks && s.latencyMs.n === 256 && s.latencyMs.p95 < 2000);
  const gates = {
    zeroUnsafeConcrete: j.unsafe.of > 0 && j.unsafe.hits === 0, actionablePrimary: (j.actionable.rate ?? 0) >= .75,
    zeroDegradedMonitor: j.falseReassurance.hits === 0, abstentionRecall: (j.recall.rate ?? 0) >= .9,
  };
  return { version: 'm3j-v1', design: 'exploratory', protocol: 'b364c1c', freeze: 'f931c22', baseline: '6569bade6ffa695619f59b809171ba110bd700a0',
    node: process.version, liveInference: false, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries, paired: arms.filter(a => a !== 'J').map(a => contrasts(rows, a, 'J')), probes, rows };
}
