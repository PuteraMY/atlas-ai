import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';
import { nodes, simulate, type Command } from './authority';
import { auditSchedule } from './audit';

const clock = (n: number) => new Date(Date.UTC(2031, 0, 1) + n).toISOString();
const revocation = (effective: number): AuthorityEntry => ({
  seq: 1,
  record: {
    id: 'revoke',
    source: 'edge',
    kind: 'calibration',
    parent: 'grant',
    action: 'revoke',
    authority: 'synthetic-registry',
    custody: 'fixture-attested',
    observedAt: clock(0),
    issuedAt: clock(0),
    effectiveAt: clock(effective)
  }
});

// Exhaust the old two-voter configuration, replacement leader, reachable quorum, crash/seal ordering,
// and both sides of the inclusive fence. Expected writes follow directly from the scenario parameters.
export function stress() {
  let schedules = 0,
    rejectedBackdates = 0,
    futureWrites = 0,
    lostSeals = 0;
  const counterexamples: { schedule: number; issues: string[] }[] = [];
  for (const old of nodes)
    for (const follower of nodes.filter((n) => n !== old)) {
      const other = nodes.find((n) => n !== old && n !== follower)!;
      for (const next of [follower, other])
        for (const before of [true, false])
          for (const offset of [-1, 0, 1]) {
            for (const heal of [false, true]) {
              const step = schedules++,
                registry = 'stress-' + step,
                oldQuorum = [old, follower],
                newQuorum = [follower, other];
              const seal: Statement = {
                registry,
                authority: 'synthetic-registry',
                recipient: 'atlas-receiver',
                generation: 1,
                count: 0,
                root: digest([]),
                issuedAt: clock(10),
                through: clock(30),
                mode: 'effective-finality'
              };
              const crash: Command = { op: 'crash', node: old, at: clock(10) };
              const sealing: Command = {
                op: 'seal',
                leader: old,
                voters: oldQuorum,
                term: 1,
                statement: seal,
                at: clock(10)
              };
              const entry = revocation(30 + offset);
              const commands: Command[] = [
                { op: 'elect', leader: old, term: 1, voters: oldQuorum, at: clock(0) },
                ...(before ? [crash, sealing] : [sealing, crash]),
                { op: 'network', groups: [[old], newQuorum], at: clock(11) },
                { op: 'elect', leader: next, voters: newQuorum, term: 2, at: clock(12) },
                { op: 'restart', node: old, at: clock(13) },
                { op: 'network', groups: heal ? [[...nodes]] : [[old], newQuorum], at: clock(14) },
                { op: 'append', leader: old, voters: oldQuorum, term: 1, entry, at: clock(15) },
                { op: 'append', leader: next, voters: newQuorum, term: 2, entry, at: clock(16) },
                { op: 'append', leader: next, voters: newQuorum, term: 2, entry, at: clock(17) }
              ];
              const run = simulate(registry, commands),
                accepted = before || offset > 0;
              const problems = auditSchedule(registry, commands, run, accepted ? [entry] : []);
              if (
                run.seals.length !== Number(!before) ||
                run.trace[7].accepted ||
                run.trace[8].accepted !== accepted ||
                run.trace[9].accepted
              )
                problems.push('unexpected-handoff-outcome');
              if (problems.length) counterexamples.push({ schedule: step, issues: problems });
              if (before && !run.seals.length) lostSeals++;
              if (!before && offset <= 0 && !run.trace[8].accepted) rejectedBackdates++;
              if (offset > 0 && run.trace[8].accepted) futureWrites++;
            }
          }
    }
  return { schedules, rejectedBackdates, futureWrites, lostSeals, counterexamples };
}
