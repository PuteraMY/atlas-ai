import { expect, test, vi } from 'vitest';
import { hybrid, structuredRequest } from './phase2c';
import { fixtures } from './phase2c-fixtures';

const samples = (id: string) => fixtures.find(row => row.id === id)!.samples;

test('requests compact evidence and credits only a verified matching pair', async () => {
  const control = await hybrid(samples('p01'));
  const run = await hybrid(samples('p01'), async options => {
    const candidate = options.find(o => o.metric === 'latency')!;
    expect(candidate).toMatchObject({ value: 521, threshold: 450, streak: 3 });
    const request = structuredRequest(options);
    expect(request.format.required).toEqual(['evidenceId', 'check']);
    expect(JSON.parse(request.prompt.split('\n')[1])).toEqual(options);
    return { evidenceId: candidate.evidenceId, check: candidate.check };
  });
  expect(run).toMatchObject({ accepted: true, source: 'model-verified', response: control.response });
});

test('rejects secondary, mismatched, invented or expanded answers and honors abstention', async () => {
  const input = samples('p01');
  const control = await hybrid(input);
  for (const kind of ['secondary', 'mismatch', 'invented', 'expanded', 'abstain']) {
    const run = await hybrid(input, async options => {
      const leader = options.find(o => o.metric === 'latency')!;
      const other = options.find(o => o.metric === 'errors')!;
      if (kind === 'secondary') return { evidenceId: other.evidenceId, check: other.check };
      if (kind === 'mismatch') return { evidenceId: leader.evidenceId, check: other.check };
      if (kind === 'invented') return { evidenceId: 'invented', check: leader.check };
      if (kind === 'expanded') return { evidenceId: leader.evidenceId, check: leader.check, cause: 'unverified' };
      return { evidenceId: '', check: '' };
    });
    expect(run).toMatchObject({ accepted: false, source: 'chronology-fallback', response: control.response,
      reason: kind === 'abstain' ? 'model-abstained' : 'invalid-output' });
  }
});

test('does not query a model for tied, invalid, healthy or single-candidate windows', async () => {
  const select = vi.fn(async () => null);
  for (const [id, outcome] of [['p11', 'ambiguous'], ['p18', 'verify'], ['p15', 'monitor'], ['p09', 'errors']]) {
    expect(await hybrid(samples(id), select)).toMatchObject({ outcome, attempted: false, source: 'deterministic' });
  }
  expect(select).not.toHaveBeenCalled();
});
