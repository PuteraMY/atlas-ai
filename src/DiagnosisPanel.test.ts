// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assess } from '../server/assessment';
import { DiagnosisPanel } from './DiagnosisPanel';
import { assessScenario, type DiagnosisResponse } from './diagnosis-contract';
import { ruleDiagnosis } from './diagnostics';

let container: HTMLDivElement;
let root: Root;
const errors = assessScenario({ scenario: 'errors' });
const healthy = assessScenario({ scenario: 'healthy' });

async function show(baseline: DiagnosisResponse, ms = false) {
  await act(() => root.render(createElement(DiagnosisPanel, { baseline, ms, onCite: vi.fn(), key: baseline.scenario })));
}

function click() {
  return act(() => container.querySelector('button')!.click());
}

function status() {
  return container.querySelector('[role="status"]')?.textContent;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('incident assessment interactions', () => {
  it('exposes an empty state in either language and skips the request', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const empty = { scenario: errors.scenario, result: ruleDiagnosis([]) };
    await show(empty);
    expect(status()).toContain('No telemetry evidence');
    await show(empty, true);
    expect(status()).toContain('Tiada bukti');
    expect(container.querySelector('button')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps local evidence during failure and confirms a successful retry', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(Response.json(errors));
    vi.stubGlobal('fetch', fetcher);
    await show(errors);
    expect(fetcher).not.toHaveBeenCalled();
    await click();
    expect(status()).toContain('Server check failed');
    expect(container.querySelector('h3')?.textContent).toBe(errors.result.diagnosis.title);
    expect(container.querySelector('button')?.textContent).toContain('Retry');
    await click();
    expect(status()).toContain('Server confirmed');
    expect(container.textContent).toContain(errors.result.diagnosis.evidenceIds[0]);
  });

  it('renders a validated adapter selection and labels rejected output as rule-based', async () => {
    const selected = await assess(errors, async () => ({
      check: 'inspect-errors', evidenceId: errors.result.evidence[1].id,
    }));
    const rejected = await assess(errors, async () => ({ check: 'unrecognized' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(selected)).mockResolvedValueOnce(Response.json(rejected)));
    await show(errors);
    await click();
    expect(status()).toContain('AI selected a read-only check');
    expect(container.textContent).toContain(selected.result.diagnosis.nextStep);
    await show(errors, true);
    expect(status()).toContain('AI memilih semakan');
    expect(container.textContent).toContain('kod status');
    await show(errors);
    await click();
    expect(status()).toContain('AI output failed validation');
    expect(container.textContent).toContain(errors.result.diagnosis.nextStep);
    expect(container.textContent).not.toContain('AI-ASSISTED');
  });

  it('cancels an in-flight check and discards late results after switching scenarios', async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    await show(errors);
    await click();
    expect(status()).toContain('Checking evidence');
    expect(container.querySelector('button')?.disabled).toBe(true);
    await show(healthy);
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(() => finish(Response.json(errors)));
    expect(status()).toContain('Local assessment');
    expect(container.querySelector('h3')?.textContent).toBe(healthy.result.diagnosis.title);
  });

  it('returns to the local finding when the client deadline expires', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })));
    await show(healthy);
    await click();
    await act(() => vi.advanceTimersByTimeAsync(17_000));
    expect(status()).toContain('Server check timed out');
    expect(container.querySelector('button')?.disabled).toBe(false);
  });
});
