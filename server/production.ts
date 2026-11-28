import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createAppServer } from './http';

const host = process.env.ATLAS_HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '8080');
if (!['127.0.0.1', '0.0.0.0', '::1'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid ATLAS_HOST or PORT');
}

// Load only build artifacts at startup. Request paths are never filesystem paths.
const root = new URL('../dist/', import.meta.url);
const types: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', webp: 'image/webp',
};
const files = new Map<string, { body: Buffer; type: string; cache: string }>();
async function asset(path: string, cache: string) {
  const type = types[path.split('.').at(-1) ?? ''];
  if (type) files.set(`/${path}`, { body: await readFile(new URL(path, root)), type, cache });
}
await asset('index.html', 'no-cache');
for (const dir of ['assets', 'fonts']) {
  for (const entry of await readdir(fileURLToPath(new URL(`${dir}/`, root)), { withFileTypes: true })) {
    if (entry.isFile() && /^[\w.-]+$/.test(entry.name)) {
      await asset(`${dir}/${entry.name}`, dir === 'assets' ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
  }
}
files.set('/', files.get('/index.html')!);

// A browser never supplies the upstream credential. Caddy authenticates the principal and
// replaces both headers. Direct loopback rehearsals ignore all identity headers.
const proxy = process.env.ATLAS_TRUST_LOCAL_PROXY;
if (proxy !== undefined && !['0','1'].includes(proxy)) throw new Error('Invalid ingress mode');
if (host === '0.0.0.0' || (proxy === '1' && host !== '127.0.0.1')) throw new Error('Loopback binding required');
const {server, shutdown} = createAppServer(files, proxy === '1' ? process.env.ATLAS_INGRESS_TOKEN ?? '' : undefined);
server.listen(port, host, () => console.info(JSON.stringify({ event: 'listening', host, port })));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
