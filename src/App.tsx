import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, AudioWaveform, ChartNoAxesColumn, Check, ChevronRight, CircleDot, Clock3, Cpu, Gauge, Globe2, Layers3, Menu, RotateCcw, ShieldCheck, Waves, X } from 'lucide-react';
import { generateTelemetry, incidentThresholds, scenarios, type Scenario } from './engine';
import { ruleDiagnosis, type Evidence } from './diagnostics';
import { CloudHero } from './CloudHero';
import { DiagnosisPanel } from './DiagnosisPanel';
import { ObservationChart, Sparkline } from './ObservationChart';
import { metricLabel, metricValue, scenarioLabels, severityLabel, storyMetric, timeline, type Metric } from './replay';

const icons = { healthy: Activity, latency: Gauge, errors: AudioWaveform, saturation: Cpu };
const metricIcons = { latency: Clock3, errors: Waves, cpu: Cpu };
const metrics = ['latency', 'errors', 'cpu'] as const;

function Replay({ scenario, ms }: { scenario: Scenario; ms: boolean }) {
  const samples = useMemo(() => generateTelemetry(scenario), [scenario]);
  const result = useMemo(() => ruleDiagnosis(samples), [samples]);
  const last = samples[samples.length - 1];
  const primary = storyMetric(scenario);
  const [metric, setMetric] = useState<Metric>(primary);
  const [index, setIndex] = useState(samples.length - 1);
  const [playing, setPlaying] = useState(false);
  const cursor = useRef<HTMLInputElement>(null);
  const phase = result.diagnosis.severity;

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
    const position = samples.findIndex(s => s.time === evidence.observedAt && s[evidence.metric] === evidence.value);
    if (position >= 0) locate(evidence.metric, position);
  }

  return <div className="replay">
    <CloudHero><div className="hero">
      <div><p className="label accent"><i className="index-mark"/>{ms ? 'Analisis insiden' : 'Incident diagnostics'}</p>
        <h1>{scenarioLabels[scenario][ms ? 1 : 0]}</h1>
        <p className="window"><Clock3 size={15}/><span className="mono">{samples[0].time} — {last.time}</span><span aria-hidden="true">/</span>
          {samples.length} {ms ? 'cerapan' : 'observations'}</p>
      </div>
      <span className={`severity ${phase}`}><CircleDot size={14}/>{severityLabel(phase, ms)}</span>
    </div></CloudHero>
    <div className="replay-transport" role="group" aria-label={ms ? "Kawalan ulang tayang" : "Replay controls"}>
      <button className="replay-button" type="button" aria-pressed={playing} onClick={togglePlayback}>
        {playing ? (ms ? "Jeda" : "Pause") : (ms ? "Main ulang tayang" : "Play replay")}
      </button>
      <progress aria-label={ms ? "Kemajuan ulang tayang" : "Replay progress"} max={samples.length} value={index + 1}/>
      <span className="mono" aria-live="off">{index + 1} / {samples.length}</span>
    </div>
    <div className="metrics" role="group" aria-label={ms ? 'Pilih metrik carta' : 'Choose chart metric'}>
      {metrics.map(key => {
        const Icon = metricIcons[key];
        const label = key === 'latency' ? (ms ? 'Latensi terkini' : 'Latest latency') : metricLabel(key, ms);
        return <button className="metric" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>
          <span className="metric-name"><Icon size={16}/>{label}<ArrowDownRight size={14}/></span>
          <span className="metric-data"><strong>{metricValue(key, last[key])}</strong><Sparkline values={samples.map(s => s[key])}/></span>
        </button>;
      })}
    </div>
    <div className="investigation-grid">
    <section id="topology" tabIndex={-1} className="panel topology" aria-labelledby="topology-title">
      <div className="panel-head"><h2 id="topology-title">{ms ? 'Topologi simulasi' : 'Simulated topology'}</h2><time className="mono">{samples[index].time}</time></div>
      <p>{ms ? 'Peta isyarat, bukan kebergantungan perkhidmatan. Pilih nod untuk melihat cerapan dalam carta.' : 'Signal map, not service dependencies. Select a node to inspect its observation in the chart.'}</p>
      <div className="topology-map">
        <div className="topology-source"><Layers3 size={17} aria-hidden="true"/>{ms ? 'Telemetri simulasi' : 'Simulated telemetry'}</div>
        <div className="topology-nodes" role="group" aria-label={ms ? 'Nod isyarat' : 'Signal nodes'}>
          {metrics.map(key => {
            const Icon = metricIcons[key];
            return <button key={key} aria-pressed={metric === key} onClick={() => locate(key, index)}>
              <Icon size={16} aria-hidden="true"/><span>{metricLabel(key, ms)}</span><strong>{metricValue(key, samples[index][key])}</strong>
            </button>;
          })}
        </div>
      </div>
    </section>
    <DiagnosisPanel baseline={{ scenario, result }} ms={ms} onCite={cite}/>
    </div>
    <div className="analysis-grid">
      <ObservationChart samples={samples} metric={metric} index={index} ms={ms} onIndex={seek} cursor={cursor}/>
      <section className="panel timeline" aria-labelledby="timeline-title">
        <div className="panel-head"><div><p className="label">{ms ? 'Urutan peristiwa' : 'Event sequence'}</p>
          <h2 id="timeline-title">{ms ? 'Garis masa insiden' : 'Incident timeline'}</h2></div><ChartNoAxesColumn size={19}/></div>
        <ol>{timeline(samples, primary).map(event => {
          const selected = metric === primary && index === event.index;
          const label = event.kind === 'initial' ? (ms ? 'Cerapan awal' : 'Initial observation')
            : event.kind === 'crossing' ? (ms ? 'Ambang pertama dicapai' : 'First threshold crossing') : (ms ? 'Cerapan terkini' : 'Latest observation');
          return <li key={event.kind} className={event.kind}>
            <button aria-pressed={selected} onClick={() => locate(primary, event.index)}>
              <time className="mono">{event.sample.time}</time><b>{label}</b>
              <span>{metricValue(primary, event.sample[primary])} · {severityLabel(event.severity, ms)}</span>
            </button>
          </li>;
        })}</ol>
        <p className="timeline-foot"><Activity size={15}/>{metricLabel(primary, ms)} · {ms ? 'Ambang' : 'Threshold'} {metricValue(primary, incidentThresholds[primary])}</p>
      </section>
    </div>
  </div>;
}

export default function App() {
  const [scenario, setScenario] = useState<Scenario>('healthy');
  const [resetCount, setResetCount] = useState(0);
  const [ms, setMs] = useState(false);
  function resetScenario() {
    setScenario('healthy');
    setResetCount(count => count + 1);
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
    ? (ms ? 'Kembangkan bar sisi' : 'Expand sidebar')
    : (ms ? 'Kuncupkan bar sisi' : 'Collapse sidebar');
  useEffect(() => { document.documentElement.lang = ms ? 'ms' : 'en'; }, [ms]);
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
    return <>
      <div className="side-head"><p className="label">{ms ? 'Senario' : 'Scenarios'}</p><button className="reset" title={ms ? 'Tetapkan semula' : 'Reset scenario'} aria-label={ms ? 'Tetapkan semula senario' : 'Reset scenario'} onClick={() => { resetScenario(); onDone?.(); }}><RotateCcw size={15}/></button></div>
      <div className="scenarios">
        {desktop && <span className="scenario-indicator" aria-hidden="true" style={{ '--active-row': scenarios.indexOf(scenario) } as CSSProperties}/>}
        {scenarios.map(id => {
          const Icon = icons[id];
          const label = scenarioLabels[id][ms ? 1 : 0];
          return <button key={id} className="scenario" aria-label={label} title={collapsed ? label : undefined} aria-pressed={scenario === id} onClick={() => { setScenario(id); onDone?.(); }}>
            <Icon size={17} aria-hidden="true"/><span className="nav-text">{label}</span>{id === scenario && <Check className="scenario-check" size={14} aria-hidden="true"/>}
             {collapsed && <span className="sidebar-tooltip" aria-hidden="true">{label}</span>}
          </button>;
        })}
      </div>
      <nav aria-label={ms ? 'Bahagian analisis' : 'Diagnostic sections'}>
        <p className="label">{ms ? 'Dalam senario ini' : 'In this replay'}</p>
        {sections.map(([id, Icon, label]) => <a key={id} href={`#${id}`} aria-current={hash === `#${id}` ? 'location' : undefined} onClick={event => {
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onDone?.();
        }} aria-label={label} title={collapsed ? label : undefined}>
          <Icon size={15} aria-hidden="true"/><span className="nav-text">{label}</span><ArrowUpRight className="nav-arrow" size={14} aria-hidden="true"/>
          {collapsed && <span className="sidebar-tooltip" aria-hidden="true">{label}</span>}
        </a>)}
      </nav>
    </>;
  }

  return <>
    <a className="skip" href="#workspace">{ms ? 'Langkau ke analisis' : 'Skip to diagnostics'}</a>
    <header className="topbar">
      <div className="brand"><span className="brand-symbol"><Layers3 size={22}/></span>ATLAS <em>AI</em></div>
      <div className="breadcrumb">{ms ? 'Ruang kerja' : 'Workspace'}<ChevronRight size={14}/><b>{ms ? 'Diagnostik' : 'Diagnostics'}</b></div>
      <button className="language" aria-label={ms ? 'EN / BM — Tukar bahasa ke bahasa Inggeris' : 'EN / BM — Switch language to Bahasa Melayu'} onClick={() => setMs(v => !v)}>
        <Globe2 size={15}/><span lang="en" className={!ms ? 'current' : ''}>EN</span><span aria-hidden="true">/</span><span lang="ms" className={ms ? 'current' : ''}>BM</span>
      </button>
    </header>
    <div className={`shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className="sidebar nav-surface">
        <button type="button" className="sidebar-toggle" aria-expanded={!sidebarCollapsed} aria-controls="desktop-navigation" aria-label={sidebarToggleLabel} title={sidebarToggleLabel} onClick={() => setSidebarCollapsed(value => !value)}>
          <ChevronRight size={18} aria-hidden="true"/>
        </button>
        <div id="desktop-navigation">{navigation()}</div>
      </aside>
      <div className="mobile-nav">
        <button type="button" className="drawer-trigger" aria-haspopup="dialog" aria-expanded={drawerOpen} aria-controls="scenario-drawer" onClick={() => { drawer.current?.showModal(); setDrawerOpen(true); }}>
          <Menu size={18} aria-hidden="true"/>{ms ? 'Buka menu senario' : 'Open scenario menu'}
        </button>
        <dialog ref={drawer} id="scenario-drawer" className="drawer nav-surface" aria-labelledby="drawer-title" onClose={() => setDrawerOpen(false)} onClick={event => {
          if (event.target !== event.currentTarget) return;
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) event.currentTarget.close();
        }}>
          <div className="drawer-head">
            <h2 id="drawer-title">{ms ? 'Menu senario' : 'Scenario menu'}</h2>
            <button type="button" autoFocus aria-label={ms ? 'Tutup menu senario' : 'Close scenario menu'} onClick={() => drawer.current?.close()}><X size={19} aria-hidden="true"/></button>
          </div>
          {navigation(() => drawer.current?.close())}
        </dialog>
      </div>
      <main id="workspace" tabIndex={-1}>
        <div className="notice"><span className="demo-tag"><i/>{ms ? 'Data simulasi' : 'Simulated data'}</span>
          <span>{ms ? 'Inferens AI dinyahaktifkan secara lalai.' : 'AI inference is disabled by default.'}</span>
          <span className="live-status">{ms ? 'Telemetri langsung tidak disambungkan' : 'Live telemetry not connected'}</span></div>
        <Replay key={`${scenario}:${resetCount}`} scenario={scenario} ms={ms}/>
      </main>
    </div>
  </>;
}
