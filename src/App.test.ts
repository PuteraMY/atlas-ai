// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    expect(notice?.textContent).toContain('SIMULATED DATA');
    expect(notice?.textContent).toContain('M2 evidence engine active');
    expect(notice?.textContent).toContain('3 experimental AI models');
    expect(notice?.textContent).toContain('Live telemetry not connected');
    const latency = container.querySelector('.metric');
    expect(latency?.textContent).toContain('Latest latency');
    expect(latency?.querySelector('strong')?.textContent).toBe(`${generateTelemetry('healthy').at(-1)?.latency} ms`);
    await act(() => container.querySelector<HTMLButtonElement>('button[aria-label$="Switch language to Bahasa Melayu"]')!.click());
    expect(notice?.textContent).toContain('DATA SIMULASI');
    expect(notice?.textContent).toContain('Enjin bukti M2 aktif');
    expect(notice?.textContent).toContain('3 model AI eksperimen');
    expect(notice?.textContent).toContain('Telemetri langsung tidak disambungkan');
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

describe('replay transport', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const frameCount = generateTelemetry('healthy').length;
  const frame = () => container.querySelector('progress')!.value;
  const playing = () => container.querySelector('.replay-button')!.getAttribute('aria-pressed');
  const click = (selector: string) => act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
  const toggle = () => click('.replay-button');
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(() => root.render(createElement(App)));
  });

  afterEach(async () => {
    try {
      await act(() => root.unmount());
    } finally {
      container.remove();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('stops on the final frame immediately and can restart with one click', async () => {
    await toggle();
    expect(frame()).toBe(1);
    for (let next = 2; next <= frameCount; next++) {
      await advance(900);
      expect(frame()).toBe(next);
      expect(playing()).toBe(next === frameCount ? 'false' : 'true');
    }
    await toggle();
    expect(frame()).toBe(1);
    expect(playing()).toBe('true');
    await advance(900);
    expect(frame()).toBe(2);
  });

  it('pauses without moving the cursor and resumes with a fresh frame delay', async () => {
    await toggle();
    await advance(900);
    expect(frame()).toBe(2);
    await advance(450);
    await toggle();
    expect(playing()).toBe('false');
    await advance(900);
    expect(frame()).toBe(2);
    await toggle();
    await advance(899);
    expect(frame()).toBe(2);
    await advance(1);
    expect(frame()).toBe(3);
  });

  it('resets an already healthy replay and cancels its pending tick', async () => {
    await click('.metric:first-child');
    expect(container.querySelector('#signal-title')?.textContent).toBe('Latency');
    await toggle();
    await advance(450);
    expect(frame()).toBe(1);
    await click('.sidebar button[aria-label="Reset scenario"]');
    expect(frame()).toBe(frameCount);
    expect(playing()).toBe('false');
    expect(container.querySelector('#signal-title')?.textContent).toBe('Error rate');
    await advance(900);
    expect(frame()).toBe(frameCount);
  });

  it('preserves the replay cursor and cadence when switching language', async () => {
    await toggle();
    await advance(450);
    await click('.language');
    expect(document.documentElement.lang).toBe('ms');
    expect(frame()).toBe(1);
    expect(playing()).toBe('true');
    await advance(450);
    expect(frame()).toBe(2);
  });

  it('switching scenarios discards an in-flight replay', async () => {
    await toggle();
    await advance(450);
    await click('.sidebar button[aria-label="Latency spike"]');
    expect(playing()).toBe('false');
    expect(frame()).toBe(frameCount);
    await toggle();
    await advance(450);
    expect(frame()).toBe(1);
    await advance(450);
    expect(frame()).toBe(2);
  });

  it('keeps the selected scenario when toggling the desktop sidebar', async () => {
    await click('.sidebar button[aria-label="Error surge"]');
    await click('.sidebar-toggle');
    const toggle = container.querySelector('.sidebar-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.sidebar .scenario[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Error surge');
    await click('.sidebar-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.sidebar .scenario[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Error surge');
  });

  it('synchronizes the selected scenario across the two navigation surfaces', async () => {
    await click('.sidebar button[aria-label="CPU saturation"]');
    expect(container.querySelector('dialog .scenario[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('CPU saturation');
    await click('.sidebar button[aria-label="Reset scenario"]');
    expect(container.querySelector('dialog .scenario[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Healthy baseline');
  });

  it('seeking to a threshold landmark during playback cancels the pending tick', async () => {
    await click('.sidebar button[aria-label="Error surge"]');
    await toggle();
    await advance(450);
    const crossing = [...container.querySelectorAll<HTMLButtonElement>('.timeline button')]
      .find(button => button.textContent?.includes('First threshold crossing'))!;
    await act(() => crossing.click());
    const slider = container.querySelector('input[type=range]')!;
    expect(slider.getAttribute('aria-valuetext')).toBe('09:40 · 6.1% · Threshold 5%');
    expect(playing()).toBe('false');
    await advance(900);
    expect(slider.getAttribute('aria-valuetext')).toBe('09:40 · 6.1% · Threshold 5%');
  });
});
