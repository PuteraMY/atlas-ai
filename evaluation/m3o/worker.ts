import { readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';
import { appendWal, handoffWal, recoverWal, resendWal, writeWal, type Payload } from './wal';

// An internal worker operates only in the private run directory chosen as its cwd by the parent.
const dir = process.cwd();
if (
  dirname(dir) !== realpathSync(tmpdir()) ||
  !/^atlas-m3o-[A-Za-z0-9]{6}$/.test(basename(dir)) ||
  (statSync(dir).mode & 0o777) !== 0o700
)
  throw Error('Expected private study directory');
const input = JSON.parse(readFileSync(0, 'utf8'));
function checkpoint(point: string) {
  writeSync(1, point + '\n');
  if (point === input.cut) process.kill(process.pid, 'SIGKILL');
}
switch (process.argv[2]) {
  case 'write':
    writeWal(dir, input.payload as Payload, checkpoint);
    break;
  case 'handoff':
    if (!handoffWal(dir, input.registry, 2, 'c', ['b', 'c'], checkpoint))
      throw Error('Directed handoff refused');
    break;
  case 'try-append': {
    const oldLeader = appendWal(dir, input.registry, 1, 'a', input.entry);
    const newLeader = appendWal(dir, input.registry, 2, 'c', input.entry);
    process.stdout.write(JSON.stringify({ oldLeader, newLeader, resend: resendWal(dir, input.registry) }));
    break;
  }
  case 'recover':
    process.stdout.write(JSON.stringify(recoverWal(dir, input.registry)));
    break;
  default:
    throw Error('Unknown WAL worker operation');
}
