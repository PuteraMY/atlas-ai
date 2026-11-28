import { Activity, AudioWaveform, Cpu, Gauge, ShieldCheck } from 'lucide-react';
import { analyze, generateTelemetry, scenarios, type Scenario } from './engine';
import { scenarioLabels, severityLabel, storyMetric } from './replay';
import { Sparkline } from './ObservationChart';

const glyphs = { healthy: Activity, latency: Gauge, errors: AudioWaveform, saturation: Cpu };

export function ScenarioDeck({
  scenario, ms, onChoose,
}: {
  scenario: Scenario;
  ms: boolean;
  onChoose: (next: Scenario) => void;
}) {
  return (
    <section className="case-deck" aria-labelledby="case-deck-title">
      <div className="case-deck-heading">
        <div>
          <p className="label">{ms ? 'KAWALAN INSIDEN' : 'INCIDENT WORKSPACE'}</p>
          <h2 id="case-deck-title">{ms ? 'Pilih senario untuk disiasat' : 'Choose an incident to investigate'}</h2>
        </div>
        <span className="case-deck-provenance"><ShieldCheck size={14} aria-hidden="true" />
          {ms ? '4 kes simulasi yang boleh diulang' : '4 reproducible synthetic cases'}
        </span>
      </div>
      <div className="case-deck-options" role="group" aria-label={ms ? 'Pilih kes simulasi' : 'Select a simulated case'}>
        {scenarios.map((candidate, position) => {
          const Icon = glyphs[candidate];
          const chosen = scenario === candidate;
          const samples = generateTelemetry(candidate);
          const severity = analyze(samples).severity;
          const label = scenarioLabels[candidate][ms ? 1 : 0];
          return (
            <button
              type="button"
              key={candidate}
              className="case-deck-option"
              data-severity={severity}
              aria-pressed={chosen}
              aria-label={ms ? `Muatkan senario: ${label}` : `Load scenario: ${label}`}
              onClick={() => onChoose(candidate)}
            >
              <span className="case-deck-count">0{position + 1}</span>
              <Icon size={18} aria-hidden="true" />
              <span className="case-deck-name">{label}<small>{severityLabel(severity, ms)}</small></span>
              <span className="case-deck-spark" aria-hidden="true">
                <Sparkline values={samples.map((sample) => sample[storyMetric(candidate)])} />
              </span>
              <span className="case-deck-indicator" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
