import process from 'node:process';
import { URL } from 'node:url';

// Playwright's API client does not inherit the HTTPS proxy used by this runner.
export function previewProxy(site) {
  const endpoint = process.env.ATLAS_PREVIEW_PROXY;
  if (site.protocol !== 'https:' || !endpoint) return undefined;
  const proxy = new URL(endpoint);
  return {
    server: proxy.origin,
    username: decodeURIComponent(proxy.username),
    password: decodeURIComponent(proxy.password),
  };
}
