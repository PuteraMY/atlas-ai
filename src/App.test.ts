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
    expect(latency?.textContent).toContain('Latest latency');
    expect(latency?.querySelector('strong')?.textContent).toBe(`${generateTelemetry('healthy').at(-1)?.latency} ms`);
    await act(() => container.querySelector<HTMLButtonElement>('button[aria-label$="Switch language to Bahasa Melayu"]')!.click());
    expect(notice?.textContent).toContain('Data simulasi');
    expect(notice?.textContent).toContain('Inferens AI dinyahaktifkan');
    expect(latency?.textContent).toContain('Latensi terkini');
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('connects timeline landmarks and M2 citations to the selected chart observation', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(() => root.render(createElement(App)));
    const click = async (selector: string, label: string) => {
      const button = [...container.querySelectorAll<HTMLButtonElement>(selector)].find(b => b.textContent?.includes(label));
      expect(button).toBeDefined();
      await act(() => button!.click());
    };
    await click('.scenario', 'Error surge');
    await click('.timeline button', 'First threshold crossing');
    const slider = container.querySelector('input[type=range]')!;
    expect(slider.getAttribute('aria-valuetext')).toBe('09:40 · 6.1% · Threshold 5%');
    expect(document.activeElement).toBe(slider);
    await click('.citation', 'synthetic:cpu:09:55');
    expect(container.querySelector('#signal-title')?.textContent).toBe('CPU utilization');
    expect(slider.getAttribute('aria-valuetext')).toBe('09:55 · 38% · Threshold 85%');
    await click('.scenario', 'Latency spike');
    expect(container.querySelector('#signal-title')?.textContent).toBe('Latency');
    expect(container.querySelector('.observation-readout code')?.textContent).toBe('synthetic:latency:09:55');
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
