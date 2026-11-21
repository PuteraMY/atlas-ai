import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';
import { nodes, type Node } from '../m3m/authority';
import { simulate, type Command } from './storage';
import { audit } from './audit';
const stamp = (ms: number) => new Date(Date.UTC(2034, 0, 1) + ms).toISOString();
export function example() {
  const at = stamp(1000),
    voters: Node[] = ['a', 'b'],
    statement: Statement = {
      registry: 'stress',
      authority: 'synthetic-registry',
      recipient: 'atlas-receiver',
      generation: 1,
      count: 0,
      root: digest([]),
      issuedAt: at,
      through: stamp(6000),
      mode: 'effective-finality'
    };
  const start: Command[] = [
    { op: 'elect', leader: 'a', term: 1, voters, at },
    { op: 'seal', leader: 'a', term: 1, voters, statement, tx: 's', at }
  ];
  const stages: Command[] = [];
  for (const op of ['write', 'flush', 'fsync', 'vote'] as const)
    for (const node of voters) stages.push({ op, node, at, tx: 's' });
  stages.push(
    { op: 'commit', at, tx: 's' },
    { op: 'install', at, tx: 's', node: 'b' },
    { op: 'create', at, tx: 's' },
    { op: 'send', at, tx: 's' }
  );
  return { at, voters, start, stages, statement };
}
export function stress(seed = 34034) {
  let random = seed >>> 0;
  const pick = (max: number) => {
    random = (Math.imul(1664525, random) + 1013904223) >>> 0;
    return Math.floor((random / 4294967296) * max);
  };
  const { start, stages, at } = example();
  const failures: { family: string; index: number; problems: string[]; schedule: Command[] }[] = [];
  let cuts = 0,
    randomSchedules = 0,
    commits = 0,
    sends = 0,
    elections = 0,
    rejectedElections = 0;
  function check(
    family: string,
    index: number,
    schedule: Command[],
    expectCommit?: boolean,
    expectSend?: boolean
  ) {
    const run = simulate('stress', schedule),
      problems = audit('stress', schedule, run);
    if (expectCommit !== undefined && Boolean(run.commits.length) !== expectCommit)
      problems.push('wrong-cut-commit');
    if (expectSend !== undefined && Boolean(run.transmissions.length) !== expectSend)
      problems.push('wrong-cut-send');
    commits += run.commits.length;
    sends += run.transmissions.length;
    elections += run.trace.filter((e) => e.op === 'elect' && e.accepted).length;
    rejectedElections += run.trace.filter((e) => e.op === 'elect' && !e.accepted).length;
    if (problems.length) failures.push({ family, index, problems, schedule });
    return run;
  }
  // Interrupt both leader and follower at every boundary. Check cut-specific liveness as well as safety.
  for (const node of ['a', 'b'] as const)
    for (let cut = 0; cut <= stages.length; cut++) {
      const interrupted: Command = { op: 'crash', node, at },
        restart: Command = { op: 'restart', node, at };
      const commands = [...start, ...stages.slice(0, cut), interrupted, restart, ...stages.slice(cut)];
      const committed = node === 'a' ? cut >= 9 : ![2, 3, 4, 5].includes(cut);
      // A follower loses its buffered write (cut 2/3) or cache (cut 4/5); stable WAL survives.
      const sent = committed && !(node === 'a' && cut === 11);
      check('crash-cut', cuts++, commands, committed, sent);
    }
  const later: AuthorityEntry = {
    seq: 1,
    record: {
      source: 'edge',
      id: 'r',
      kind: 'calibration',
      action: 'revoke',
      parent: 'p',
      authority: 'synthetic-registry',
      custody: 'fixture-attested',
      issuedAt: at,
      effectiveAt: stamp(6000),
      observedAt: at
    }
  };
  for (let i = 0; i < 512; i++) {
    const prefix = pick(stages.length + 1),
      commands: Command[] = [...start, ...stages.slice(0, prefix)];
    for (let j = 0; j < 32; j++) {
      const node = nodes[pick(3)],
        tx = pick(2) ? 's' : 'next';
      const options: Command[] = [
        ...stages.map((s) => ({ ...s, tx })),
        { op: 'tear', node, at },
        { op: 'rollback', node, at },
        { op: 'disk-fail', node, at },
        { op: 'disk-repair', node, at },
        { op: 'crash', node, at },
        { op: 'restart', node, at },
        { op: 'network', at, groups: pick(2) ? [['a'], ['b', 'c']] : [[...nodes]] },
        { op: 'elect', leader: 'b', voters: ['b', 'c'], term: 2, at },
        { op: 'append', at, tx: 'next', leader: 'b', term: 2, voters: ['b', 'c'], entry: later },
        { op: 'write', at, node, tx },
        { op: 'flush', at, node, tx },
        { op: 'fsync', at, node, tx },
        { op: 'vote', at, node, tx }
      ];
      commands.push(options[pick(options.length)]);
    }
    check('generated', randomSchedules++, commands);
  }
  let backdatesRejected = 0,
    laterAppendsCommitted = 0,
    handoffs = 0;
  for (const nextLeader of ['b', 'c'] as const)
    for (const offset of [-1, 0, 1]) {
      const voters: Node[] = ['b', 'c'];
      const entry: AuthorityEntry = {
        ...later,
        record: { ...later.record, effectiveAt: stamp(6000 + offset) }
      };
      const commands: Command[] = [
        ...start,
        ...stages,
        { op: 'crash', at, node: 'a' },
        { op: 'elect', term: 2, leader: nextLeader, voters, at },
        { op: 'append', at, term: 2, leader: nextLeader, voters, entry, tx: 'next' }
      ];
      for (const op of ['write', 'flush', 'fsync', 'vote'] as const)
        for (const node of voters) commands.push({ op, node, at, tx: 'next' });
      commands.push({ op: 'commit', at, tx: 'next' });
      const run = check('fence-after-election', handoffs++, commands, true, true);
      const appended = run.committed.length === 1 && run.commits.at(-1)?.tx === 'next';
      const refused = run.trace.some((t) => t.op === 'append' && !t.accepted);
      if (offset > 0 && appended) laterAppendsCommitted++;
      if (offset <= 0 && refused && !appended) backdatesRejected++;
      if (offset > 0 ? !appended : !refused || appended)
        failures.push({
          family: 'fence-after-election',
          index: handoffs - 1,
          problems: ['wrong-fence-boundary'],
          schedule: commands
        });
    }
  return {
    seed,
    cuts,
    randomSchedules,
    handoffs,
    backdatesRejected,
    laterAppendsCommitted,
    commits,
    sends,
    elections,
    rejectedElections,
    counterexamples: failures
  };
}
