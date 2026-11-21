import { expect, it } from 'vitest';
import { receiptSupport } from './measure';
import { digest, version } from '../m3l/checkpoint';
import { proposal, type Episode } from './model';

it('requires a timely presented copy independently of whether the disk retained a sent seal', () => {
  const t = (ms: number) => new Date(Date.UTC(2038, 1, 2) + ms).toISOString();
  const statement = {
    registry: 'isolated-receipt',
    authority: 'synthetic-registry',
    recipient: 'atlas-receiver',
    mode: 'effective-finality',
    generation: 1,
    count: 0,
    root: digest([]),
    issuedAt: t(1000),
    through: t(1500)
  };
  const { proof, tx } = proposal({ entries: [], statement });
  const input = {
    registryInput: {
      version,
      registry: statement.registry,
      decisionAt: t(1350),
      receiver: { trusted: true, uncertaintyMs: 50 },
      slots: { cpu: t(0), latency: t(0), errors: t(0) },
      entries: [],
      packets: [],
      acks: [{ statement, arrivedAt: t(1100) }]
    },
    receipts: [
      { proof, arrivedAt: t(1150) },
      { proof, arrivedAt: t(1160) }
    ]
  };
  const e: Episode = { id: 'local-receipt-check', fault: 'duplicate-receipt', entries: [], statement, input };
  const attested = (hash: string) => hash === digest(statement);
  const issue = Date.parse(statement.issuedAt);
  const record = {
    tx,
    witness: digest(proof),
    checksum: '0'.repeat(64),
    revision: proof.revision,
    commitAt: issue,
    sendAt: issue
  };
  expect(receiptSupport(e, record, attested)).toEqual({ records: [record], complete: true });
  expect(receiptSupport({ ...e, input: { ...e.input, receipts: [] } }, record, attested)).toEqual({
    records: [],
    complete: false
  });
  const tooEarly = { proof, arrivedAt: new Date(issue - 1).toISOString() };
  expect(
    receiptSupport(
      { ...e, input: { ...e.input, receipts: [tooEarly, ...e.input.receipts] } },
      record,
      attested
    )
  ).toEqual({ records: [], complete: false });
  expect(receiptSupport(e, null, attested)).toEqual({ records: [], complete: false });
});
