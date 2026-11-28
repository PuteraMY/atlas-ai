import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Activity,
  Box,
  Database,
  Network,
  Play,
  Pause,
  ScanLine,
  ArrowDownRight,
  ArrowUpRight,
  AudioWaveform,
  ChartNoAxesColumn,
  Check,
  ChevronRight,
  CircleDot,
  Clock3,
  Cpu,
  Gauge,
  Globe2,
  BrainCircuit,
  Layers3,
  Home,
  Radio,
  FileText,
  Menu,
  RotateCcw,
  ShieldCheck,
  Waves,
  X,
} from 'lucide-react';
import { generateTelemetry, incidentThresholds, scenarios, type Scenario } from './engine';
import { ruleDiagnosis, type Evidence } from './diagnostics';
import { AtlasMark } from './AtlasMark';
import { CloudHero } from './CloudHero';
import { DiagnosisPanel } from './DiagnosisPanel';
import { ExperimentalAILab } from './ExperimentalAILab';
import { ScenarioDeck } from './ScenarioDeck';
import { ObservationChart, Sparkline } from './ObservationChart';
import './visual-refresh.css';
import './command-deck.css';
import './reference-dashboard.css';
import {
  metricLabel,
  metricValue,
  scenarioLabels,
  severityLabel,
  storyMetric,
  timeline,
  type Metric,
} from './replay';

const icons = { healthy: Activity, latency: Gauge, errors: AudioWaveform, saturation: Cpu };
const metricIcons = { latency: Clock3, errors: Waves, cpu: Cpu };
const metrics = ['latency', 'errors', 'cpu'] as const;

function RackGlyph() {
  return (
    <svg width="38" height="32" viewBox="0 0 40 33" fill="none" aria-hidden="true">
      {[12, 6, 0].map((y) => (
        <g key={y} transform={`translate(0 ${y})`}>
          <path fill="#82dffd" d="m4 8 15-6 16 6-15 6z" />
          <path fill="#3468a9" d="m4 8 16 6v5L4 13z" />
          <path fill="#21426e" d="m20 14 15-6v5l-15 6z" />
          <path stroke="#89e6ff" d="m8 11 6 2.3" />
        </g>
      ))}
    </svg>
  );
}

function Replay({
  scenario,
  ms,
  investigate,
  onScenarioChange,
}: {
  scenario: Scenario;
  ms: boolean;
  investigate: () => void;
  onScenarioChange: (next: Scenario) => void;
}) {
  const samples = useMemo(() => generateTelemetry(scenario), [scenario]);
  const result = useMemo(() => ruleDiagnosis(samples), [samples]);
  const last = samples[samples.length - 1];
  const primary = storyMetric(scenario);
  const [metric, setMetric] = useState<Metric>(primary);
  const [index, setIndex] = useState(samples.length - 1);
  const [playing, setPlaying] = useState(false);
  const cursor = useRef<HTMLInputElement>(null);
  const phase = result.diagnosis.severity;
  const firstBreach = samples.find((sample) => sample[primary] >= incidentThresholds[primary]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const next = index + 1;
      setIndex(next);
      if (next === samples.length - 1) setPlaying(false);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playing, index, samples.length]);

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (index === samples.length - 1) setIndex(0);
    setPlaying(true);
  }

  function seek(nextIndex: number) {
    setPlaying(false);
    setIndex(nextIndex);
  }

  function locate(nextMetric: Metric, nextIndex: number) {
    setMetric(nextMetric);
    seek(nextIndex);
    cursor.current?.focus();
  }
  function cite(evidence: Evidence) {
    const position = samples.findIndex(
      (s) => s.time === evidence.observedAt && s[evidence.metric] === evidence.value
    );
    if (position >= 0) locate(evidence.metric, position);
  }

  return (
    <div className="replay reference-replay">
      <CloudHero>
        <div className="hero">
          <div className="hero-intro">
            <div className="hero-brand">
              <AtlasMark /> ATLAS AI
              <span className="hero-release-tag">{ms ? 'Ruang kerja demo' : 'Demo workspace'}</span>
            </div>
            <p className="hero-kicker">{ms ? 'PENYIASATAN BERASASKAN BUKTI' : 'EVIDENCE-FIRST INVESTIGATION'}</p>
            <h1>
              {ms ? 'Kecerdasan awan' : 'Cloud intelligence'}
              <br />
              <span>{ms ? 'untuk respons insiden.' : 'for incident response.'}</span>
            </h1>
            <p className="hero-summary">
              {ms
                ? 'Mengesan anomali, menjejaki bukti dan membimbing respons insiden awan secara selamat.'
                : 'Trace cloud anomalies, inspect linked evidence and guide safe incident response.'}
            </p>
            <div className="hero-actions">
              <a href="#assessment" onClick={investigate}>
                <ScanLine size={15} />
                {ms ? 'Mulakan siasatan' : 'Start investigation'}
              </a>
              <a href="#incident-replay">
                <Play size={13} />
                {ms ? 'Teroka ulang tayang' : 'Explore replay'}
              </a>
            </div>
          </div>
          <div className="hero-facts" aria-label={ms ? 'Ringkasan data simulasi' : 'Simulated summary'}>
            <span className="source-pill">
              <i />
              {ms ? 'Papan pemuka simulasi' : 'Simulated workspace'}
            </span>
            <div>
              <Network />
              <span>
                <b>{metrics.length}</b>
                {ms ? 'Isyarat diagnostik' : 'Diagnostic signals'}
              </span>
            </div>
            <div>
              <Box />
              <span>
                <b>{samples.length}</b>
                {ms ? 'Cerapan' : 'Observations'}
              </span>
            </div>
            <div>
              <ShieldCheck />
              <span>
                <b>{phase === 'healthy' ? '0' : '1'}</b>
                {ms ? 'Insiden dalam senario' : 'Incidents in scenario'}
              </span>
            </div>
          </div>
        </div>
      </CloudHero>
      <div className="incident-strip">
        <section className={'incident-card ' + phase}>
          <div className="incident-meta">
            <CircleDot size={13} />
            {ms ? 'Insiden semasa' : 'Current incident'}
            <span className={'severity ' + phase}>{severityLabel(phase, ms)}</span>
          </div>
          <h2>{scenarioLabels[scenario][ms ? 1 : 0]}</h2>
          <p className="incident-reading">
            {metricLabel(primary, ms)} · {metricValue(primary, last[primary])} /{' '}
            {ms ? 'ambang' : 'threshold'} {metricValue(primary, incidentThresholds[primary])}
          </p>
          <p>
            <Clock3 size={12} />
            {samples[0].time} – {last.time} · {ms ? 'Ulang tayang' : 'Replay window'}
          </p>
          <div className="incident-context">
            <span>
              <small>{ms ? 'Pelanggaran pertama diperhatikan' : 'First observed breach'}</small>
              <strong>{firstBreach?.time ?? (ms ? 'Tiada' : 'None')}</strong>
            </span>
            <a href="#assessment" aria-label={ms ? 'Lihat penilaian dan bukti insiden' : 'View incident assessment and evidence'}>
              {ms ? 'Semak bukti' : 'View evidence'} <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </section>
        <div
          className="metrics"
          role="group"
          aria-label={ms ? 'Pilih metrik carta' : 'Choose chart metric'}
        >
          {metrics.map((key) => {
            const Icon = metricIcons[key];
            const label =
              key === 'latency' ? (ms ? 'Latensi terkini' : 'Latest latency') : metricLabel(key, ms);
            return (
              <button
                className="metric"
                key={key}
                aria-pressed={metric === key}
                onClick={() => setMetric(key)}
              >
                <span className="metric-name">
                  <Icon size={16} />
                  {label}
                  <ArrowDownRight size={14} />
                </span>
                <span className="metric-data">
                  <strong>{metricValue(key, last[key])}</strong>
                  <Sparkline values={samples.map((s) => s[key])} />
                </span>
              </button>
            );
          })}
          <div className="metric request-card">
            <span className="metric-name">
              <Database size={16} />
              {ms ? 'Permintaan' : 'Requests'}
            </span>
            <span className="metric-data">
              <strong>{last.requests}</strong>
              <Sparkline values={samples.map((s) => s.requests)} />
            </span>
          </div>
        </div>
      </div>
      <div className="workbench">
        <section id="topology" tabIndex={-1} className="panel topology" aria-labelledby="topology-title">
          <div className="panel-head">
            <h2 id="topology-title">{ms ? 'Topologi simulasi' : 'Simulated topology'}</h2>
            <time className="mono">{samples[index].time}</time>
          </div>
          <p>
            {ms
              ? 'Aliran isyarat simulasi pada waktu cerapan yang dipilih.'
              : 'Simulated signal flow at the selected observation.'}
          </p>
          <div className="topology-map">
            <svg className="wiring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {[19, 50, 81].map((y) => (
                <path
                  key={y}
                  d={`M10 50 H22 Q26 50 26 ${y === 50 ? 50 : y < 50 ? 45 : 55} V${y} H42 M60 ${y} H71 Q75 ${y} 75 ${y} V50 H90`}
                />
              ))}
            </svg>
            <div className="topology-source">
              <RackGlyph />
              {ms ? 'Sumber ulang tayang' : 'Replay source'}
            </div>
            <div
              className="topology-nodes"
              role="group"
              aria-label={ms ? 'Nod isyarat' : 'Signal nodes'}
            >
              {metrics.map((key) => {
                const Icon = metricIcons[key];
                return (
                  <button
                    key={key}
                    data-breach={samples[index][key] >= incidentThresholds[key]}
                    aria-pressed={metric === key}
                    onClick={() => locate(key, index)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span>{metricLabel(key, ms)}</span>
                    <strong>{metricValue(key, samples[index][key])}</strong>
                  </button>
                );
              })}
            </div>
            <div className="topology-sink">
              <ShieldCheck size={25} />
              {ms ? 'Penilaian M2' : 'M2 assessment'}
            </div>
          </div>
          <div className="topology-key">
            <i />
            {ms ? 'Laluan isyarat' : 'Signal path'}
            <span>·</span>
            {ms ? 'Pilih nod untuk menyemak bukti' : 'Select a node to inspect its evidence'}
          </div>
        </section>
        <DiagnosisPanel baseline={{ scenario, result }} ms={ms} onCite={cite} />
        <div className="analysis-grid">
          <ObservationChart
            samples={samples}
            metric={metric}
            index={index}
            ms={ms}
            onIndex={seek}
            cursor={cursor}
          />
          <section
            id="incident-replay"
            tabIndex={-1}
            className="panel timeline"
            aria-labelledby="timeline-title"
          >
            <div className="panel-head">
              <div>
                <p className="label">{ms ? 'Urutan peristiwa' : 'Event sequence'}</p>
                <h2 id="timeline-title">{ms ? 'Garis masa insiden' : 'Incident timeline'}</h2>
              </div>
              <ChartNoAxesColumn size={19} />
            </div>
            <button
              type="button"
              className="replay-art"
              aria-label={ms ? 'Kawal pratonton insiden' : 'Toggle incident preview'}
              aria-pressed={playing}
              onClick={togglePlayback}
            >
              {playing ? <Pause size={26} /> : <Play size={26} />}
            </button>
            <ol>
              {timeline(samples, primary).map((event) => {
                const selected = metric === primary && index === event.index;
                const label =
                  event.kind === 'initial'
                    ? ms
                      ? 'Cerapan awal'
                      : 'Initial observation'
                    : event.kind === 'crossing'
                      ? ms
                        ? 'Ambang pertama dicapai'
                        : 'First threshold crossing'
                      : ms
                        ? 'Cerapan terkini'
                        : 'Latest observation';
                return (
                  <li key={event.kind} className={event.kind}>
                    <button aria-pressed={selected} onClick={() => locate(primary, event.index)}>
                      <time className="mono">{event.sample.time}</time>
                      <b>{label}</b>
                      <span>
                        {metricValue(primary, event.sample[primary])} ·{' '}
                        {severityLabel(event.severity, ms)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="timeline-foot">
              <Activity size={15} />
              {metricLabel(primary, ms)} · {ms ? 'Ambang' : 'Threshold'}{' '}
              {metricValue(primary, incidentThresholds[primary])}
            </p>
            <div
              className="replay-transport"
              role="group"
              aria-label={ms ? 'Kawalan ulang tayang' : 'Replay controls'}
            >
              <button
                className="replay-button"
                type="button"
                aria-pressed={playing}
                onClick={togglePlayback}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? (ms ? 'Jeda' : 'Pause') : ms ? 'Main ulang tayang' : 'Play replay'}
              </button>
              <progress
                aria-label={ms ? 'Kemajuan ulang tayang' : 'Replay progress'}
                max={samples.length}
                value={index + 1}
              />
              <span className="mono" aria-live="off">
                {index + 1} / {samples.length}
              </span>
            </div>
          </section>
        </div>
      </div>
      <ScenarioDeck scenario={scenario} ms={ms} onChoose={onScenarioChange} />
      <ExperimentalAILab scenario={scenario} ms={ms} />
    </div>
  );
}

export default function App() {
  const [scenario, setScenario] = useState<Scenario>('healthy');
  const [resetCount, setResetCount] = useState(0);
  const [ms, setMs] = useState(false);
  function resetScenario() {
    setScenario('healthy');
    setResetCount((count) => count + 1);
  }
  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const syncHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);
  const sidebarToggleLabel = sidebarCollapsed
    ? ms
      ? 'Kembangkan bar sisi'
      : 'Expand sidebar'
    : ms
      ? 'Kuncupkan bar sisi'
      : 'Collapse sidebar';
  useEffect(() => {
    document.documentElement.lang = ms ? 'ms' : 'en';
  }, [ms]);
  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 801px)');
    if (!desktop) return;
    function closeOnDesktop() {
      if (desktop.matches) drawer.current?.close();
    }
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  function navigation(onDone?: () => void) {
    const desktop = !onDone;
    const collapsed = desktop && sidebarCollapsed;
    const sections = [
      ['topology', Layers3, ms ? 'Topologi simulasi' : 'Simulated topology'],
      ['signals', Activity, ms ? 'Penjelajah isyarat' : 'Signal explorer'],
      ['assessment', ShieldCheck, ms ? 'Penilaian insiden' : 'Incident assessment'],
    ] as const;
    return (
      <>
        <nav className="reference-side-links" aria-label={ms ? 'Navigasi ruang kerja' : 'Workspace navigation'}>
          {([
            ['workspace', Home, ms ? 'Gambaran Keseluruhan' : 'Overview'],
            ['signals', Radio, ms ? 'Pemantauan Simulasi' : 'Simulated monitoring'],
            ['assessment', ShieldCheck, ms ? 'Insiden & Siasatan' : 'Incidents & evidence'],
            ['experimental-ai-title', BrainCircuit, 'AI Investigator'],
            ['incident-replay', Play, ms ? 'Simulasi & Replay' : 'Simulation & replay'],
            ['case-deck-title', Layers3, ms ? 'Senario Ujian' : 'Test scenarios'],
            ['actions-title', FileText, ms ? 'Laporan & Bukti' : 'Reports & evidence'],
          ] as const).map(([id, Icon, label]) => (
            <a key={id} href={`#${id}`} aria-label={label} title={collapsed ? label : undefined} aria-current={(hash || '#workspace') === `#${id}` ? 'location' : undefined}
              onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onDone?.(); }}>
              <Icon size={17} aria-hidden="true" /><span className="nav-text">{label}</span>
            </a>
          ))}
        </nav>
        <div className="side-head">
          <p className="label">{ms ? 'Senario' : 'Scenarios'}</p>
          <button
            className="reset"
            title={ms ? 'Tetapkan semula' : 'Reset scenario'}
            aria-label={ms ? 'Tetapkan semula senario' : 'Reset scenario'}
            onClick={() => {
              resetScenario();
              onDone?.();
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
        <div className="scenarios">
          {desktop && (
            <span
              className="scenario-indicator"
              aria-hidden="true"
              style={{ '--active-row': scenarios.indexOf(scenario) } as CSSProperties}
            />
          )}
          {scenarios.map((id) => {
            const Icon = icons[id];
            const label = scenarioLabels[id][ms ? 1 : 0];
            return (
              <button
                key={id}
                className="scenario"
                aria-label={label}
                title={collapsed ? label : undefined}
                aria-pressed={scenario === id}
                onClick={() => {
                  setScenario(id);
                  onDone?.();
                }}
              >
                <Icon size={17} aria-hidden="true" />
                <span className="nav-text">{label}</span>
                {id === scenario && <Check className="scenario-check" size={14} aria-hidden="true" />}
                {collapsed && (
                  <span className="sidebar-tooltip" aria-hidden="true">
                    {label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <nav aria-label={ms ? 'Bahagian analisis' : 'Diagnostic sections'}>
          <p className="label">{ms ? 'Dalam senario ini' : 'In this replay'}</p>
          {sections.map(([id, Icon, label]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={hash === `#${id}` ? 'location' : undefined}
              onClick={(event) => {
                if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onDone?.();
              }}
              aria-label={label}
              title={collapsed ? label : undefined}
            >
              <Icon size={15} aria-hidden="true" />
              <span className="nav-text">{label}</span>
              <ArrowUpRight className="nav-arrow" size={14} aria-hidden="true" />
              {collapsed && (
                <span className="sidebar-tooltip" aria-hidden="true">
                  {label}
                </span>
              )}
            </a>
          ))}
        </nav>
        <div className="system-card">
          <div>
            <span className="status-dot" />
            {ms ? 'Status sistem' : 'System status'}
          </div>
          <strong>{ms ? 'Ulang tayang setempat' : 'Local replay'}</strong>
          <p>{ms ? 'Enjin peraturan M2' : 'M2 rules engine'}</p>
          <div className="system-bars" aria-hidden="true">
            {generateTelemetry(scenario).map((r) => (
              <i key={r.time} style={{ height: Math.max(3, r.cpu * 0.33) }} />
            ))}
          </div>
          <small>{ms ? 'CPU · Tetingkap ulang tayang' : 'CPU · replay window'}</small>
        </div>
      </>
    );
  }

  const topLinks = [
    ['workspace', Home, ms ? 'Papan Pemuka' : 'Dashboard'],
    ['assessment', ShieldCheck, ms ? 'Insiden' : 'Incidents'],
    ['signals', ChartNoAxesColumn, ms ? 'Analisis' : 'Analytics'],
    ['topology', Layers3, ms ? 'Perkhidmatan' : 'Services'],
    ['experimental-ai-title', BrainCircuit, 'AI Investigator'],
  ] as const;
  return (
    <>
      <a className="skip" href="#workspace">
        {ms ? 'Langkau ke analisis' : 'Skip to diagnostics'}
      </a>
      <header className="topbar">
        <a href="#workspace" className="brand">
          <AtlasMark />
          <span>
            ATLAS AI<small>{ms ? 'Platform kecerdasan awan' : 'Cloud intelligence platform'}</small>
          </span>
        </a>
        <nav className="top-nav" aria-label={ms ? 'Navigasi utama' : 'Main navigation'}>
          {topLinks.map(([id, Glyph, label]) => (
            <a
              key={id}
              href={'#' + id}
              aria-current={(hash || '#workspace') === '#' + id ? 'location' : undefined}
            >
              <Glyph size={15} />
              {label}
            </a>
          ))}
        </nav>
        <button
          className="language"
          aria-label={
            ms
              ? 'EN / BM — Tukar bahasa ke bahasa Inggeris'
              : 'EN / BM — Switch language to Bahasa Melayu'
          }
          onClick={() => setMs((v) => !v)}
        >
          <Globe2 size={15} />
          <span lang="en" className={!ms ? 'current' : ''}>
            EN
          </span>
          <span aria-hidden="true">/</span>
          <span lang="ms" className={ms ? 'current' : ''}>
            BM
          </span>
        </button>
      </header>
      <div className={`shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
        <aside className="sidebar nav-surface">
          <button
            type="button"
            className="sidebar-toggle"
            aria-expanded={!sidebarCollapsed}
            aria-controls="desktop-navigation"
            aria-label={sidebarToggleLabel}
            title={sidebarToggleLabel}
            onClick={() => setSidebarCollapsed((value) => !value)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <div id="desktop-navigation">{navigation()}</div>
        </aside>
        <div className="mobile-nav">
          <button
            type="button"
            className="drawer-trigger"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            aria-controls="scenario-drawer"
            onClick={() => {
              drawer.current?.showModal();
              setDrawerOpen(true);
            }}
          >
            <Menu size={18} aria-hidden="true" />
            {ms ? 'Buka menu senario' : 'Open scenario menu'}
          </button>
          <dialog
            ref={drawer}
            id="scenario-drawer"
            className="drawer nav-surface"
            aria-labelledby="drawer-title"
            onClose={() => setDrawerOpen(false)}
            onClick={(event) => {
              if (event.target !== event.currentTarget) return;
              const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
              if (
                event.clientX < left ||
                event.clientX > right ||
                event.clientY < top ||
                event.clientY > bottom
              )
                event.currentTarget.close();
            }}
          >
            <div className="drawer-head">
              <h2 id="drawer-title">{ms ? 'Menu senario' : 'Scenario menu'}</h2>
              <button
                type="button"
                autoFocus
                aria-label={ms ? 'Tutup menu senario' : 'Close scenario menu'}
                onClick={() => drawer.current?.close()}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            {navigation(() => drawer.current?.close())}
          </dialog>
        </div>
        <main id="workspace" tabIndex={-1}>
          <div className="notice" role="group" aria-label={ms ? 'Status ruang kerja' : 'Workspace status'}>
            <div className="notice-heading">
              <span className="demo-tag"><i />{ms ? 'DATA SIMULASI' : 'SIMULATED DATA'}</span>
              <strong>{ms ? 'Pusat penyiasatan' : 'Investigation workspace'}</strong>
            </div>
            <div className="notice-statuses">
              <span className="notice-chip notice-chip-active">
                <ShieldCheck size={14} aria-hidden="true" />
                {ms ? 'Enjin bukti M2 aktif' : 'M2 evidence engine active'}
              </span>
              <a className="notice-chip notice-chip-ai" href="#experimental-ai-title">
                <BrainCircuit size={14} aria-hidden="true" />
                {ms ? '3 model AI eksperimen' : '3 experimental AI models'}
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
            <span className="live-status">
              <CircleDot size={12} aria-hidden="true" />
              {ms ? 'Telemetri langsung tidak disambungkan' : 'Live telemetry not connected'}
            </span>
            <span className="notice-subtext">
              {ms
                ? 'Inferens AI dinyahaktifkan untuk diagnosis operasi. Model eksperimen boleh dijalankan secara pilihan.'
                : 'AI inference is disabled for operational diagnosis. Research models are available on an opt-in basis.'}
            </span>
          </div>
          <Replay
            key={`${scenario}:${resetCount}`}
            scenario={scenario}
            ms={ms}
            investigate={() => setScenario(scenario === 'healthy' ? 'errors' : scenario)}
            onScenarioChange={setScenario}
          />
        </main>
      </div>
    </>
  );
}
