import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import type { DiagnosisResponse } from './diagnosis-contract';
import { requestDiagnosis } from './diagnosis-client';

type Assessment =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'success'; response: DiagnosisResponse };

export function DiagnosisPanel({ baseline, ms }: { baseline: DiagnosisResponse; ms: boolean }) {
  const [assessment, setAssessment] = useState<Assessment>({ status: 'idle' });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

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
      if (active.current === controller) setAssessment({ status: 'failed' });
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) active.current = null;
    }
  }

  const { result, selection } = assessment.status === 'success' ? assessment.response : baseline;
  const assisted = result.diagnosis.mode === 'model-assisted';
  const finding = result.diagnosis;
  const hasEvidence = result.evidence.length > 0;
  const serverStatus = {
    none: ms ? 'AI memilih semakan berdasarkan bukti yang dipetik.' : 'AI selected a read-only check from the cited evidence.',
    disabled: ms ? 'Pelayan mengesahkan penilaian berasaskan peraturan. Inferens AI dinyahaktifkan.' : 'Server confirmed the rule-based assessment. AI inference is disabled.',
    timeout: ms ? 'Masa semakan AI tamat. Penilaian berdasarkan peraturan.' : 'AI check timed out. Showing the rule-based assessment.',
    'invalid-output': ms ? 'Output AI gagal pengesahan. Penilaian berdasarkan peraturan.' : 'AI output failed validation. Showing the rule-based assessment.',
    'provider-error': ms ? 'Penyedia AI tidak tersedia. Penilaian berdasarkan peraturan.' : 'AI provider unavailable. Showing the rule-based assessment.',
    'missing-data': ms ? 'Tiada bukti telemetri tersedia.' : 'No telemetry evidence available.',
  };
  const statusText = {
    idle: ms ? 'Penilaian setempat. Semakan pelayan tersedia.' : 'Local assessment. Server check available.',
    loading: ms ? 'Menyemak bukti pada pelayan…' : 'Checking evidence on the server…',
    success: serverStatus[result.fallbackReason],
    failed: ms ? 'Semakan pelayan gagal. Penilaian setempat dipaparkan.' : 'Server check failed. Showing the local assessment.',
  };

  return <section className="section diagnosis" aria-labelledby="diagnosis-heading">
    <div className="section-head">
      <div>
        <div className="section-kicker">03 / EVIDENCE-BASED DIAGNOSTICS</div>
        <h2 id="diagnosis-heading">{ms ? 'Penilaian insiden' : 'Incident assessment'}</h2>
      </div>
      <span className="rule-tag"><Sparkles size={14}/> {assisted ? 'AI-ASSISTED' : 'RULE ENGINE v0.1'}</span>
    </div>
    <p role="status">{hasEvidence ? statusText[assessment.status]
      : serverStatus['missing-data']}</p>
    {hasEvidence && <>
      <button type="button" className="lang" disabled={assessment.status === 'loading'} onClick={assess}>
        {assessment.status === 'failed'
          ? (ms ? 'Cuba semula' : 'Retry server check')
          : (ms ? 'Semak pada pelayan' : 'Check on server')}
      </button>
      <div className="diagnosis-grid">
        <div>
          <h3>{finding.title}</h3>
          <p>{finding.hypothesis}</p>
          <p className="uncertainty">{ms ? 'Ketidakpastian' : 'Uncertainty'}: {finding.uncertainty}</p>
          <div className="next-step">
            <span>{ms ? 'LANGKAH SETERUSNYA' : 'RECOMMENDED NEXT STEP'}</span>
            <p>{finding.nextStep}</p>
            {selection && <small className="evidence-source">{selection.evidenceId}</small>}
            <p className="approval-note"><ShieldCheck size={14}/>{ms ? 'Tindakan memerlukan kelulusan manusia.' : 'Human approval required. No automatic actions.'}</p>
          </div>
        </div>
        <div className="evidence">
          <span className="finding-label">{ms ? 'BUKTI DIPETIK' : 'CITED EVIDENCE'}</span>
          {result.evidence.filter(item => finding.evidenceIds.includes(item.id)).map(item =>
            <div key={item.id}>
              <span className="evidence-bullet"/>
              <span>{item.metric.toUpperCase()}: {item.value}{item.unit}
                <small className="evidence-source">{item.source} · {item.observedAt} · {item.id}</small>
              </span>
            </div>)}
          <div className="evidence-foot">{ms ? 'Sumber bukti simulasi' : 'Synthetic evidence source'}</div>
        </div>
      </div>
    </>}
  </section>;
}
