import type { RefObject } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, List } from 'lucide-react';
import { incidentThresholds, type Signal } from './engine';
import { snapshot } from './diagnostics';
import { metricLabel, metricValue, type Metric } from './replay';

type Props = {
  samples: Signal[]; metric: Metric; index: number; ms: boolean;
  onIndex: (index: number) => void; cursor: RefObject<HTMLInputElement>;
};

export function Sparkline({ values }: { values: number[] }) {
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const points = values.map((v, i) => `${i * 80 / (values.length - 1 || 1)},${23 - (v - low) * 19 / span}`).join(' ');
  return <svg aria-hidden="true" viewBox="0 0 82 26" className="spark"><polyline points={points}/></svg>;
}

export function ObservationChart({ samples, metric, index, ms, onIndex, cursor }: Props) {
  const item = samples[index];
  const threshold = incidentThresholds[metric];
  const value = (v: number) => metricValue(metric, v);
  const step = metric === 'latency' ? 100 : metric === 'cpu' ? 10 : 2;
  const peak = Math.max(threshold, ...samples.map(s => s[metric]));
  const ceiling = Math.ceil(peak * 1.12 / step) * step;
  const max = metric === 'cpu' ? Math.min(100, ceiling) : ceiling;
  const x = (i: number) => 100 * i / (samples.length - 1 || 1);
  const y = (n: number) => 100 - 100 * n / max;
  const points = samples.map((s, i) => `${x(i)},${y(s[metric])}`).join(' ');
  const cited = snapshot([item]).find(e => e.metric === metric)!;
  const text = `${item.time} · ${value(item[metric])} · ${ms ? 'Ambang' : 'Threshold'} ${value(threshold)}`;

  return <section id="signals" tabIndex={-1} className="panel signals" aria-labelledby="signal-title">
    <div className="panel-head">
      <div><p className="label">{ms ? 'Isyarat diperhatikan' : 'Observed signal'}</p>
        <h2 id="signal-title">{metricLabel(metric, ms)}</h2></div>
      <span className="mono time-window">{samples[0].time} – {samples.at(-1)?.time}</span>
    </div>
    <div className="chart-legend"><span><i className="line-key"/>{ms ? 'Cerapan' : 'Observed'}</span>
      <span><i className="dash-key"/>{ms ? 'Ambang' : 'Threshold'} {value(threshold)}</span></div>
    <div className="plot-frame">
      <div aria-hidden="true" className="y-axis mono">{[max, max / 2, 0].map(n => <span key={n}>{value(n)}</span>)}</div>
      <div className="plot-area">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="signal-area" x2="0%" y2="100%">
          <stop stopColor="#a86bfa" stopOpacity=".47"/><stop offset="1" stopColor="#865dd6" stopOpacity=".035"/>
        </linearGradient></defs>
        {[0,25,50,75,100].map(n => <line key={n} className="gridline" x1="0" x2="100" y1={n} y2={n}/>)}
        <polygon points={`0,100 ${points} 100,100`} className="chart-fill"/>
        <line className="threshold" x1="0" x2="100" y1={y(threshold)} y2={y(threshold)}/>
        <polyline className="trace" points={points}/>
        <line className="cursor-line" x1={x(index)} x2={x(index)} y1="0" y2="100"/>
      </svg>
      {samples.map((s, i) => <i aria-hidden="true" key={s.time} className={i === index ? 'point chosen' : 'point'}
        style={{ left: `${x(i)}%`, top: `${y(s[metric])}%` }}/>)}
      <span aria-hidden="true" className={`point-value ${index > (samples.length - 1) / 2 ? 'align-end' : ''} ${y(item[metric]) < 21 ? 'under' : ''}`}
        style={{ left: `${x(index)}%`, top: `${y(item[metric])}%` }}>{value(item[metric])}</span>
      <input type="range" className="chart-cursor" ref={cursor} min={0} max={samples.length - 1} value={index}
        aria-label={ms ? 'Pilih cerapan carta' : 'Select chart observation'} aria-valuetext={text} aria-describedby="signal-title"
        onChange={e => onIndex(e.currentTarget.valueAsNumber)}/>
    </div>
      <div className="axis mono">{[0, Math.floor((samples.length - 1) / 2), samples.length - 1].map(i =>
        <span key={i} style={{ left: `${x(i)}%` }}>{samples[i].time}</span>)}</div>
    </div>
    <div className="observation-readout">
      <div><span className="label">{ms ? 'Cerapan dipilih' : 'Selected observation'}</span>
        <p><b className="mono">{item.time}</b><span> / </span><strong>{value(item[metric])}</strong></p>
        <code>{cited.id}</code></div>
      <div className="stepper">
        <button disabled={index === 0} aria-label={ms ? 'Cerapan sebelumnya' : 'Previous observation'} onClick={() => onIndex(index - 1)}><ArrowLeft/></button>
        <button disabled={index === samples.length - 1} aria-label={ms ? 'Cerapan seterusnya' : 'Next observation'} onClick={() => onIndex(index + 1)}><ArrowRight/></button>
      </div>
    </div>
    <details><summary><List size={16}/>{ms ? 'Jadual cerapan' : 'Observation table'}<ChevronDown size={15}/></summary>
      <table><caption>{metricLabel(metric, ms)} · {ms ? 'Ambang' : 'Threshold'} {value(threshold)}</caption>
        <thead><tr><th>{ms ? 'Masa' : 'Time'}</th><th>{metricLabel(metric, ms)}</th><th>{ms ? 'Kedudukan' : 'Threshold status'}</th></tr></thead>
        <tbody>{samples.map(s => <tr key={s.time}><th scope="row">{s.time}</th><td>{value(s[metric])}</td>
          <td>{s[metric] >= threshold ? (ms ? 'Mencapai ambang' : 'At or above') : (ms ? 'Di bawah' : 'Below')}</td></tr>)}</tbody></table>
    </details>
  </section>;
}
