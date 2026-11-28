import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.PORT ?? '10000');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid hosted port');
if (!/^\$2[aby]\$\d{2}\$[./a-zA-Z0-9]{53}$/.test(process.env.ATLAS_JUDGE_HASH ?? '')) {
  throw new Error('A bcrypt hash is required for owner preview access');
}
const appPort = port === 8080 ? '8081' : '8080';
const token = randomBytes(32).toString('hex');
const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => { for (const child of children) child.kill('SIGKILL'); }, 6500).unref();
}
function start(command, args, env) {
  const child = spawn(command, args, { env, stdio: 'inherit' });
  children.add(child);
  child.once('error', () => stop(1));
  child.once('close', () => {
    children.delete(child);
    if (!stopping) stop(1);
  });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop(0));
start(process.execPath, ['--import', 'tsx', 'server/production.ts'], {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: appPort,
  ATLAS_HOST: '127.0.0.1', ATLAS_TRUST_LOCAL_PROXY: '1', ATLAS_INGRESS_TOKEN: token,
});
let ready = false;
for (let attempt = 0; !stopping && attempt < 100; attempt++) {
  try {
    const res = await globalThis.fetch(`http://127.0.0.1:${appPort}/api/readyz`, {
      headers: { 'X-Atlas-Principal': 'startup', 'X-Atlas-Ingress-Token': token },
      signal: globalThis.AbortSignal.timeout(1000),
    });
    ready = res.ok && (await res.json()).status === 'ready';
    if (ready) break;
  } catch { /* Node may still be starting. */ }
  await delay(100);
}
if (ready && !stopping) {
  start('caddy', ['run', '--config', 'deploy/owner-preview/Caddyfile'], {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), ATLAS_APP_PORT: appPort,
    ATLAS_JUDGE_HASH: process.env.ATLAS_JUDGE_HASH, ATLAS_INGRESS_TOKEN: token,
  });
} else if (!stopping) stop(1);
