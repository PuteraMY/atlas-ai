// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from './App';
import { generateTelemetry } from './engine';

it('discloses the demo before a server check and labels the observed latency accurately', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  try {
    await act(() => root.render(createElement(App)));
    const notice = container.querySelector('.notice');
    expect(notice?.textContent).toContain('Simulated data');
    expect(notice?.textContent).toContain('AI inference is disabled');
    const latency = container.querySelector('.metric');
    expect(latency?.textContent).toContain('LATEST LATENCY');
    expect(latency?.querySelector('strong')?.textContent).toBe(`${generateTelemetry('healthy').at(-1)?.latency} ms`);
    await act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Toggle interface language"]')!.click());
    expect(notice?.textContent).toContain('Data simulasi');
    expect(notice?.textContent).toContain('Inferens AI dinyahaktifkan');
    expect(latency?.textContent).toContain('LATENSI TERKINI');
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
