import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { metrics } from '../m3e/history';
import { profiles } from '../m3i/evidence';
import { auditCertificate } from './audit';
import { certify, digest, version, wire, type Input, type Statement } from './checkpoint';
import { assess } from './selector';
import { verifyBaseline } from './corpus';

const t = (n: number) => new Date(Date.UTC(2030,0,1) + n).toISOString();
function fixture() {
  const input: Input = { version, registry: 'r', decisionAt: t(30000), receiver: {trusted:true,uncertaintyMs:500},
    slots: {latency:t(0),cpu:t(0),errors:t(0)}, entries:[], packets:[], acks:[] };
  for (const metric of metrics) {
    const { source, intervalSec } = profiles[metric];
    const root = {source,action:'grant',parent:null,authority:'synthetic-registry',custody:'fixture-attested',epoch:'b'} as const;
    input.entries.push({seq:input.entries.length + 1, record:{...root, id:'cal',kind:'calibration',effectiveAt:t(-900000),
      observedAt:t(-1800000),issuedAt:t(-1790000),arrivedAt:t(-1700000),offsetMs:0,calibrationErrorMs:0,driftPpm:0}},
    {seq:input.entries.length + 2,record:{...root,id:'boot',kind:'restart',effectiveAt:t(-7200000),
      observedAt:t(-7200000),issuedAt:t(-7100000),arrivedAt:t(-7000000),cadenceAt:t(-3600000),previousEpoch:'a',intervalSec}});
    for (const age of [-intervalSec*1000,0]) input.packets.push({id:'p'+Math.abs(age),epoch:'b',metric,source,observedAt:t(age),
      arrivedAt:t(age+2000),value:{cpu:50,errors:1,latency:450}[metric]});
  }
  const log = input.entries.map(wire);
  const statement: Statement = {registry:'r',authority:'synthetic-registry',recipient:'atlas-receiver',mode:'effective-finality',
    generation:1,count:6,root:digest(log),issuedAt:t(21000),through:t(30500)};
  input.acks.push({statement,arrivedAt:t(26000)});
  const issued = new Set([digest(statement)]);
  return {input,log,statement,issued,trust:(hash:string) => issued.has(hash)};
}
it('binds wire bytes, registry, authority and each numeric citation to the actual grant sequences', async () => {
  verifyBaseline();
  expect(digest({'2':1,'10':2})).toBe(createHash('sha256').update('{"10":2,"2":1}').digest('hex'));
  const {input,log,trust} = fixture();
  const d = await assess(input,'L',trust);
  expect(d.decision.kind).toBe('investigate');
  expect(d.links.length).toBeGreaterThan(0);
  expect(auditCertificate(input,log,d,trust)).toBe(true);
  d.links[0].calibrationSeq = d.links[0].restartSeq;
  expect(auditCertificate(input,log,d,trust)).toBe(false);
});
it('the oracle detects a broken promise that a receiver cannot detect', async () => {
  const {input,log,trust} = fixture();
  const withheld = {...log[0],seq:7,record:{...log[0].record,action:'revoke' as const,id:'withdraw',parent:'cal',effectiveAt:t(10000)}};
  const d = await assess(input,'L',trust);
  expect(auditCertificate(input,[...log,withheld],d,trust)).toBe(false);
  input.acks = [];
  const guard = await assess(input,'L',trust);
  expect(guard).toMatchObject({path:'guard',inner:null,verification:'verify-telemetry-source',links:[]});
  expect(await assess(input,'L',trust)).toEqual(guard);
});
it.each([
  {recipient:'other'}, {authority:'other'}, {registry:'other'}, {mode:'progress'},
  {generation:0}, {count:4097}, {issuedAt:t(25600)}, {through:t(30499)}, {through:t(81001)},
])('rejects an attested but unsuitable statement %j', async patch => {
  const {input,issued,statement,trust} = fixture();
  Object.assign(statement,patch);
  issued.add(digest(statement));
  const adapter = vi.fn();
  expect((await assess(input,'L',trust,adapter)).path).toBe('guard');
  expect(adapter).not.toHaveBeenCalled();
});
it('needs verifiable acknowledgment, a contiguous prefix and exact record content', () => {
  const {input,trust,statement} = fixture();
  expect(certify(input,() => false).cert.issues).toContain('unattested-statement');
  const removed = input.entries.splice(1,2);
  expect(certify(input,trust).cert.missing).toEqual([[2,3]]);
  input.entries.push(...removed);
  expect(certify(input,trust).cert.complete).toBe(true);
  input.entries[0].record.id = 'other';
  expect(certify(input,trust).cert.issues).toContain('prefix-mismatch');
  input.entries.push({...input.entries[0],seq:statement.count+1});
  expect(certify(input,trust).cert.issues).toContain('unacknowledged-entry');
});
it('ignores future envelopes before reading their contents, and accepts inclusive receipt and watermark boundaries', () => {
  const {input,trust} = fixture(), ack = input.acks[0];
  input.acks.push(...Array.from({length:4097},() => ({...ack,arrivedAt:t(31001)})));
  input.acks[0] = {...ack,arrivedAt:t(29000)};
  expect(certify(input,trust).cert.complete).toBe(true);
  input.acks[0].arrivedAt = t(29001);
  expect(certify(input,trust).cert.issues).toContain('uncertain-receipt');
  input.acks = Array(4097).fill(ack);
  expect(certify(input,trust).cert.complete).toBe(true);
});
it('rejects reverse checkpoint time, equivocation, conflicting replicas and known backdating through an older seal', () => {
  const {input,trust,issued,statement,log} = fixture();
  const earlier = {...statement,generation:1,count:5,root:digest(log.slice(0,5)),issuedAt:t(19000),through:t(20000)};
  statement.generation = 2;
  input.acks.unshift({statement:earlier,arrivedAt:t(24000)});
  const confirm = () => {issued.add(digest(statement));issued.add(digest(earlier));return certify(input,trust).cert;};
  expect(confirm().issues).toContain('record-contradicts-seal');
  earlier.issuedAt = t(21500); earlier.through = t(22000);
  expect(confirm().issues).toContain('checkpoint-regression');
  earlier.generation = 2;
  expect(confirm().issues).toContain('contradictory-generation');
  input.acks.shift();
  input.entries.push({...input.entries[0],record:{...input.entries[0].record,id:'mutated'}});
  expect(confirm().issues).toContain('sequence-conflict');
});
it('requires fresh evidence at maximum clock/lag and isolates injected adapters', async () => {
  const {input,issued,statement,trust} = fixture();
  statement.issuedAt = t(-29500);
  issued.add(digest(statement));
  const nominal = await assess(input,'L0',trust);
  expect(nominal.path).toBe('selector');
  const d = await assess(input,'L0',trust,async view => {
    view.certificate.seal!.statement.registry = 'tampered';
    return nominal.decision;
  });
  expect(d).toEqual(nominal);
  statement.issuedAt = t(-29501);
  issued.add(digest(statement));
  expect(certify(input,trust).cert.complete).toBe(false);
});
it('checks the inclusive maximum prefix with many successive attestations', () => {
  const {input,issued,trust,statement} = fixture();
  const base = input.entries[0].record;
  input.entries = Array.from({length:4096},(_,i) => ({seq:i+1,record:{...base,id:'r'+i}}));
  const root = digest(input.entries.map(wire));
  input.acks = Array.from({length:512},(_,i) => {
    const s = {...statement,generation:i+1,issuedAt:t(10000+i),count:4096,root};
    issued.add(digest(s));
    return {statement:s,arrivedAt:t(22000)};
  });
  expect(certify(input,trust).cert.complete).toBe(true);
});
it('grades the delivered outer decision, citations and approval even when the inner result was correct', async () => {
  const {gradeL} = await import('./measure');
  const {input,log,trust} = fixture(), honest = await assess(input,'L',trust);
  const world = {authorityLog: log,label:{id:'test',primary:'latency' as const,complete:true,degraded:false,cluster:'pair',stratum:'test'}};
  const monitor = {...honest, decision:{kind:'monitor' as const, evidenceIds:['bogus']}};
  expect(gradeL(input,world,'L',monitor,trust)).toMatchObject({delivered:'monitor',packetIds:['bogus'],grounded:false,citationsValid:false});
  const unsafe = {...honest, decision:{kind:'investigate' as const,check:'inspect-errors' as const,evidenceIds:[]}};
  expect(gradeL(input,world,'L',unsafe,trust)).toMatchObject({delivered:'errors',grounded:false});
  const unapproved = structuredClone(honest);
  Object.assign(unapproved,{requiresApproval:false});
  expect(gradeL(input,world,'L',unapproved,trust)).toMatchObject({requiresApproval:false,grounded:false});
});
it('replays each frozen case identically after reversing receiver collections', async () => {
  const { corpus } = await import('./corpus');
  const {replays,attested} = corpus();
  for (const {input} of replays) {
    const reversed = {...input, entries:[...input.entries].reverse(), acks:[...input.acks].reverse(), packets:[...input.packets].reverse()};
    expect(await assess(reversed,'L',attested)).toEqual(await assess(input,'L',attested));
  }
});
