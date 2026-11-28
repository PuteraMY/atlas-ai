import { useMemo, useState } from 'react';
import { BrainCircuit, ShieldAlert } from 'lucide-react';
import type { Scenario } from './engine';
import { runExperimentalAI } from './experimental-ai';

const names = { ml: 'ML detector', dl: 'Neural detector', fusion: 'Fused detector' } as const;
const metricNames = { latency: 'Latency', errors: 'Error rate', cpu: 'CPU', requests: 'Requests' } as const;

export function ExperimentalAILab({ scenario, ms }: { scenario: Scenario; ms: boolean }) {
  const [enabled, setEnabled] = useState(false);
  const evaluations = useMemo(() => enabled ? runExperimentalAI(scenario) : null, [enabled, scenario]);

  return (
    <section className="panel experimental-ai" aria-labelledby="experimental-ai-title">
      <div className="panel-head">
        <div>
          <p className="label accent">{ms ? 'Penyelidikan AI' : 'AI research'}</p>
          <h2 id="experimental-ai-title">{ms ? 'Makmal model eksperimen' : 'Experimental model lab'}</h2>
        </div>
        <BrainCircuit size={22} aria-hidden="true" />
      </div>
      <p className="experimental-ai-explain">
        {ms
          ? 'Jalankan pemberat ML dan neural yang benar-benar dilatih dalam Fasa 6A pada data ulang tayang sintetik semasa. Hasil ini bukan diagnosis produksi atau keyakinan yang disahkan untuk dunia sebenar.'
          : 'Run the actual Phase 6A trained ML and neural weights against the current synthetic replay. These outputs are not production diagnoses or validated real-world confidence.'}
      </p>
      <button
        type="button"
        className="confirm"
        aria-pressed={enabled}
        onClick={() => setEnabled((current) => !current)}
      >
        <BrainCircuit size={16} aria-hidden="true" />
        {enabled
          ? (ms ? 'Tutup eksperimen' : 'Close experiment')
          : (ms ? 'Jalankan model AI eksperimen' : 'Run experimental AI models')}
      </button>
      {evaluations && (
        <div className="experimental-ai-results" role="region" aria-label={ms ? 'Keputusan AI eksperimen' : 'Experimental AI results'}>
          {evaluations.map(({ arm, result }) => (
            <div className="experimental-ai-result" key={arm}>
              <span className="label">{names[arm]}</span>
              <strong>{result.probability === null ? '—' : `${(result.probability * 100).toFixed(1)}%`}</strong>
              <span>
                {result.decision === 'abstain'
                  ? (ms ? 'Menahan keputusan' : 'Abstained')
                  : result.decision === 'alert'
                    ? (ms ? 'Isyarat eksperimen: amaran' : 'Experimental alert')
                    : (ms ? 'Isyarat eksperimen: tiada amaran' : 'Experimental clear')}
              </span>
              {result.explanation && (
                <small>
                  {ms ? 'Kepekaan tertinggi' : 'Top sensitivity'}: {metricNames[result.explanation.metric]}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="experimental-ai-warning">
        <ShieldAlert size={17} aria-hidden="true" />
        {ms
          ? 'Model ini gagal ambang kelayakan asal, khususnya recall dan generalisasi. Skor hanya daripada data sintetik. Tiada ramalan atau tindakan infrastruktur diaktifkan; diagnosis M2 yang selamat kekal sebagai keputusan utama.'
          : 'These models failed release qualification, notably recall and generalization. Scores use synthetic data only. Forecasts and infrastructure actions stay disabled; safe M2 rules remain authoritative.'}
      </p>
    </section>
  );
}
