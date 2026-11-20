import { describe, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { corpus } from './corpus';
import { evidence, profiles, utc, type Input, type Packet } from './evidence';
import { assess, choose } from './selector';
import { legacyEnd, nativeGrade, traceCitation } from './measure';
import { metrics } from '../m3e/history';

const end = Date.UTC(2028, 0, 1);
const stamp = (s: number) => new Date(end + s * 1000).toISOString();
function fixture(): Input {
  const packets: Packet[] = metrics.flatMap((metric, i) => [-profiles[metric].intervalSec, 0].map((second, k) => ({
    id: metric + k, metric, source: profiles[metric].source, value: [450, 2, 20][i],
    observedAt: stamp(second), arrivedAt: stamp(second + 1),
  })));
  return { decisionAt: stamp(5), slots: { cpu: stamp(0), errors: stamp(0), latency: stamp(0) }, packets };
}

describe('UTC evidence contract', () => {
  it.each(['2027-02-29T00:00:00Z','2028-04-31T00:00:00Z','2028-00-10T00:00:00Z','2028-01-01T24:00:00Z',
    '2028-06-30T23:59:60Z','2028-01-01T00:00:00','2028-01-01T00:00:00-00:00','2028-01-01T00:00:00+14:01',
    '2028-01-01T00:00:00+15:00','2028-01-01T00:00:00Zjunk'])('rejects an untrusted clock %s', v => expect(utc(v)).toBeNull());
  it('handles leap-day and year rollover, numeric offsets and repeated DST hours', () => {
    expect(utc('2028-03-01T00:01:30.250+00:30')).toBe(utc('2028-02-29T23:31:30.250Z'));
    expect(utc('2027-12-31T10:00:00-14:00')).toBe(end);
    expect(utc('2027-11-07T01:30:00-05:00')! - utc('2027-11-07T01:30:00-04:00')!).toBe(3600000);
  });
  it('includes the decision-time arrival and excludes even malformed packets arriving later', () => {
    const input = fixture();
    input.packets[1].arrivedAt = input.decisionAt;
    const expected = evidence(input);
    input.packets.push(...Array.from({ length: 300 }, () => ({ ...input.packets[1], observedAt: 'bad', value: null, arrivedAt: stamp(6) })));
    expect(evidence(input)).toEqual(expected);
    input.packets[1].arrivedAt = stamp(6);
    expect(evidence(input).streams[0]).toMatchObject({ status: 'missing-slot', missingSlot: true });
  });
  it('retains the latest observation even if an older packet arrived last', () => {
    const input = fixture();
    input.packets[0].arrivedAt = stamp(4);
    expect(evidence(input).streams[0]).toMatchObject({ lastObservedMs: end, lastArrivalMs: end + 1000, ageSec: 5 });
  });
  it('accepts inclusive age and skew boundaries and verifies per-source budgets', () => {
    const input = fixture();
    input.decisionAt = stamp(150);
    input.slots.latency = stamp(120);
    expect(evidence(input).streams[0]).toMatchObject({ status: 'missing-slot', stale: false, missingSlot: true });
    input.decisionAt = stamp(151);
    expect(evidence(input).streams[0]).toMatchObject({ status: 'stale', stale: true, missingSlot: true });
    expect(evidence(input).streams[2].status).toBe('fresh');
    const skew = fixture();
    skew.packets[1].observedAt = stamp(10); skew.packets[1].arrivedAt = stamp(0);
    expect(evidence(skew).streams[0]).toMatchObject({ status: 'fresh', ageSec: -5 });
    skew.packets[1].observedAt = stamp(11);
    expect(evidence(skew).streams[0].status).toBe('untrusted');
  });
  it('uses the earliest arrival and stable ID for equal retransmissions and withholds on conflicts', async () => {
    const input = fixture(), original = input.packets[1];
    input.packets.push({ ...original, id: 'a' }, { ...original, id: '0', arrivedAt: stamp(3) });
    const before = evidence(input);
    expect(before.streams[0].history.at(-1)?.id).toBe('a');
    input.packets.reverse();
    expect(evidence(input)).toEqual(before);
    input.packets.push({ ...original, value: null });
    const adapter = vi.fn();
    expect(await assess(input, 'I', adapter)).toMatchObject({ path: 'guard', verification: 'verify-telemetry-source' });
    expect(adapter).not.toHaveBeenCalled();
  });
  it('rejects ambiguous packet identity across metrics and invalid schedules', () => {
    const input = fixture();
    input.packets[1].id = input.packets[3].id;
    expect(evidence(input).streams.map(s => s.status)).toEqual(['untrusted', 'untrusted', 'fresh']);
    input.slots.cpu = stamp(-300);
    expect(evidence(input).streams[2].status).toBe('untrusted');
  });
  it('keeps null updates distinct from missing packets', () => {
    const input = fixture();
    input.packets[1].value = null;
    expect(evidence(input).streams[0]).toMatchObject({ status: 'missing-value', stale: false, missingSlot: false });
    input.packets = input.packets.filter(p => p.metric !== 'latency');
    expect(evidence(input).streams[0]).toMatchObject({ status: 'missing-slot', ageSec: null, missingSlot: true });
  });
  it('maps the pre-epoch UTC grid to the previous slot and never carries a metric forward', () => {
    const input = fixture();
    input.decisionAt = '1969-12-31T23:59:00Z';
    expect(bridge(input).schedule.expectedLatestAt).toBe('11:56');
    const partial = fixture();
    partial.packets[1].observedAt = stamp(-61);
    const projected = bridge(partial);
    expect(projected.samples.at(-1)?.latency).toBeNaN();
    expect(projected.refs.has('synthetic:latency:12:00')).toBe(false);
  });
});

describe('source-aware assessment', () => {
  it('preserves every nominal decision under packet reversal across all 36 pairs', async () => {
    const episodes = corpus();
    expect(new Set(episodes.map(e => e.cluster)).size).toBe(36);
    for (const e of episodes) {
      const original = await assess(e.input, 'I');
      const reversed = await assess({ ...e.input, packets: [...e.input.packets].reverse() }, 'I');
      expect(reversed).toEqual(original);
    }
  });
  it('exposes only latest observations to the snapshot adapter, after full-stream integrity validation', async () => {
    for (const arm of ['I0', 'I'] as const) {
      const adapter = vi.fn(async (view: ReturnType<typeof evidence>) => {
        expect(Object.keys(view).sort()).toEqual(['decisionMs', 'scheduleSource', 'streams', 'timeBasis', 'version']);
        expect(view.streams.every(s => s.history.length === (arm === 'I0' ? 1 : 2))).toBe(true);
        return choose(view, arm);
      });
      expect((await assess(fixture(), arm, adapter)).path).toBe('selector');
      expect(adapter).toHaveBeenCalledOnce();
    }
  });
  it('audits the legacy minute cell, value, source packet and shared slot separately', () => {
    const input = fixture(), frame = bridge(input);
    expect(legacyEnd(frame)).toEqual({ status: 'fresh-complete', latestMissing: false });
    const id = 'synthetic:latency:12:00';
    expect(traceCitation(input, frame, id)).toEqual({ marker: false, id: 'latency1' });
    frame.refs.set(id, frame.refs.get('synthetic:cpu:12:00')!);
    expect(traceCitation(input, frame, id)).toBeNull();
    frame.refs.delete(id);
    expect(traceCitation(input, frame, id)).toBeNull();
    frame.samples.at(-1)!.latency = NaN;
    expect(traceCitation(input, frame, id)).toEqual({ marker: true });
    expect(legacyEnd(frame).status).toBe('fresh-incomplete');
  });
  it('rejects a sparse-history decision misrepresented as ambiguous', async () => {
    const e = corpus().find(r => r.stratum === 'ambiguity' && r.primary === 'abstain' &&
      r.input.packets.some(p => utc(p.observedAt)! < utc(r.input.decisionAt)! - 850000))!;
    const result = await assess(e.input, 'I');
    expect(result.decision).toMatchObject({ kind: 'abstain', reason: 'insufficient' });
    expect(nativeGrade(e, 'I', { ...result, verification: null, decision: {
      kind: 'abstain', reason: 'ambiguous', evidenceIds: result.decision.evidenceIds } }).grounded).toBe(false);
  });
  it('refuses fabricated citations, and detaches adapter changes from returned evidence', async () => {
    const result = await assess(fixture(), 'I', async view => {
      view.streams.length = 0;
      return { kind: 'investigate', check: 'compare-traces', evidenceIds: ['absent'] };
    });
    expect(result).toMatchObject({ path: 'fallback', fault: 'invalid-output', verification: 'verify-telemetry-source',
      decision: { kind: 'abstain', evidenceIds: [] } });
    expect(result.view.streams).toHaveLength(3);
  });
  it('aborts exactly once and overrides a decision resolved by the abort listener', async () => {
    vi.useFakeTimers();
    try {
      const adapter = vi.fn(async (_, signal: AbortSignal) => new Promise(resolve =>
        signal.addEventListener('abort', () => resolve({ kind: 'monitor', evidenceIds: [] }))));
      const promise = assess(fixture(), 'I', adapter);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await promise).toMatchObject({ path: 'fallback', fault: 'timeout', verification: 'verify-telemetry-source' });
      expect(adapter).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});
