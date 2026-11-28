import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CheckCheck, Link2, LoaderCircle, ShieldCheck } from 'lucide-react';
import type { DiagnosisResponse } from './diagnosis-contract';
import { requestDiagnosis } from './diagnosis-client';

import type { Evidence } from './diagnostics';
import { displayFinding, metricLabel, metricValue, storyMetric } from './replay';

type Assessment =
  | { status: 'idle' | 'loading' | 'failed' | 'timeout' }
  | { status: 'success'; response: DiagnosisResponse };

export function DiagnosisPanel({
  baseline,
  ms,
  onCite,
}: {
  baseline: DiagnosisResponse;
  ms: boolean;
  onCite: (evidence: Evidence) => void;
}) {
  const [assessment, setAssessment] = useState<Assessment>({ status: 'idle' });
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    []
  );

  async function assess() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setAssessment({ status: 'loading' });
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await requestDiagnosis(baseline, controller.signal);
      if (active.current === controller) setAssessment({ status: 'success', response });
    } catch {
      if (active.current === controller)
        setAssessment({ status: controller.signal.aborted ? 'timeout' : 'failed' });
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) active.current = null;
    }
  }

  const response = assessment.status === 'success' ? assessment.response : baseline;
  const { result, selection } = response;
  const text = displayFinding(response, ms);
  const assisted = result.diagnosis.mode === 'model-assisted';
  const finding = result.diagnosis;
  const hasEvidence = result.evidence.length > 0;
  const serverStatus = {
    none: ms
      ? 'AI memilih semakan berdasarkan bukti yang dipetik.'
      : 'AI selected a read-only check from the cited evidence.',
    disabled: ms
      ? 'Pelayan mengesahkan penilaian berasaskan peraturan. Inferens AI dinyahaktifkan.'
      : 'Server confirmed the rule-based assessment. AI inference is disabled.',
    timeout: ms
      ? 'Masa semakan AI tamat. Penilaian berdasarkan peraturan.'
      : 'AI check timed out. Showing the rule-based assessment.',
    'invalid-output': ms
      ? 'Output AI gagal pengesahan. Penilaian berdasarkan peraturan.'
      : 'AI output failed validation. Showing the rule-based assessment.',
    'provider-error': ms
      ? 'Penyedia AI tidak tersedia. Penilaian berdasarkan peraturan.'
      : 'AI provider unavailable. Showing the rule-based assessment.',
    'missing-data': ms ? 'Tiada bukti telemetri tersedia.' : 'No telemetry evidence available.',
  };
  const statusText = {
    idle: ms
      ? 'Penilaian setempat. Semakan pelayan tersedia.'
      : 'Local assessment. Server check available.',
    loading: ms ? 'Menyemak bukti pada pelayan…' : 'Checking evidence on the server…',
    success: serverStatus[result.fallbackReason],
    timeout: ms
      ? 'Masa semakan pelayan tamat. Penilaian setempat dipaparkan.'
      : 'Server check timed out. Showing the local assessment.',
    failed: ms
      ? 'Semakan pelayan gagal. Penilaian setempat dipaparkan.'
      : 'Server check failed. Showing the local assessment.',
  };

  const retry =
    assessment.status === 'failed' ||
    assessment.status === 'timeout' ||
    (assessment.status === 'success' &&
      ['timeout', 'provider-error', 'invalid-output'].includes(result.fallbackReason));
  return (
    <>
      <section
        id="assessment"
        tabIndex={-1}
        className="panel diagnosis"
        aria-labelledby="diagnosis-heading"
      >
        <div className="panel-head">
          <div>
            <p className="label accent">{ms ? 'Penyiasat AI' : 'AI Investigator'}</p>
            <h2 id="diagnosis-heading">{ms ? 'Penilaian insiden' : 'Incident assessment'}</h2>
          </div>
          {hasEvidence && (
            <button className="confirm" disabled={assessment.status === 'loading'} onClick={assess}>
              {assessment.status === 'loading' ? <LoaderCircle size={16} /> : <CheckCheck size={16} />}
              {retry
                ? ms
                  ? 'Cuba semula'
                  : 'Retry server check'
                : ms
                  ? 'Semak pada pelayan'
                  : 'Check on server'}
            </button>
          )}
        </div>
        <p role="status" className={`assessment-state ${assessment.status}`}>
          <i />
          {hasEvidence ? statusText[assessment.status] : serverStatus['missing-data']}
        </p>
        {hasEvidence && (
          <div className="investigator-steps" role="list" aria-label={ms ? 'Langkah siasatan' : 'Investigation steps'}>
            {([
              { label: ms ? 'Semak isyarat' : 'Inspect signal', status: 'done' },
              { label: ms ? 'Pautkan bukti' : 'Link evidence', status: 'done' },
              { label: ms ? 'Nilai hipotesis' : 'Review hypothesis', status: 'review' },
              { label: ms ? 'Kelulusan manusia' : 'Human approval', status: 'pending' },
            ] as const).map((step, index) => (
              <div key={step.status + index} role="listitem" className={`investigator-step ${step.status}`}>
                <span className="step-dot" aria-hidden="true">{step.status === 'done' ? '✓' : index + 1}</span>
                <span>{step.label}</span>
              </div>
            ))}
          </div>
        )}
        {hasEvidence && (
          <div className="diagnosis-grid">
            <div className="evidence">
              <div className="label">
                <Link2 size={14} />
                {ms ? 'Bukti dipetik' : 'Cited observations'}
              </div>
              {result.evidence
                .filter((item) => finding.evidenceIds.includes(item.id))
                .map((item) => (
                  <button key={item.id} onClick={() => onCite(item)} className="citation">
                    <span>
                      <b>{metricLabel(item.metric, ms)}</b>
                      <strong>{metricValue(item.metric, item.value)}</strong>
                    </span>
                    <span>
                      <code>{item.id}</code>
                      <ArrowUpRight size={15} />
                    </span>
                  </button>
                ))}
            </div>
            <div>
              <div className="label">
                {assisted
                  ? ms
                    ? 'Semakan dipilih AI'
                    : 'AI-selected investigation'
                  : ms
                    ? 'Dapatan berdasarkan peraturan'
                    : 'Rule-based finding'}
              </div>
              <h3>{text.title}</h3>
              <p>{text.hypothesis}</p>
              <p className="uncertainty">
                <b>{ms ? 'Ketidakpastian' : 'Uncertainty'}</b> · {text.uncertainty}
              </p>
            </div>
          </div>
        )}
      </section>
      {hasEvidence && (
        <section className="panel actions" aria-labelledby="actions-title">
          <div className="panel-head">
            <div>
              <p className="label">{ms ? 'Panduan operasi' : 'Operations guide'}</p>
              <h2 id="actions-title">{ms ? 'Cadangan tindakan' : 'Recommended actions'}</h2>
            </div>
            <ShieldCheck size={19} />
          </div>
          <div className="next-step">
            <p className="label">{ms ? 'Siasatan baca sahaja' : 'Read-only investigation'}</p>
            <p>{text.nextStep}</p>
            {selection && <code>{selection.evidenceId}</code>}
          </div>
          <p className="approval">
            <ShieldCheck size={17} />
            {ms
              ? 'Tindakan memerlukan kelulusan manusia. Tiada tindakan automatik.'
              : 'Actions require human approval. No automatic actions.'}
          </p>
          <a
            className="action-link"
            href="#signals"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              const cited =
                result.evidence.find((e) => e.id === selection?.evidenceId) ??
                result.evidence.find((e) => e.metric === storyMetric(response.scenario));
              if (cited) {
                event.preventDefault();
                onCite(cited);
              }
            }}
          >
            {ms ? 'Periksa cerapan' : 'Inspect observation'}
            <ArrowUpRight size={15} />
          </a>
        </section>
      )}
    </>
  );
}
