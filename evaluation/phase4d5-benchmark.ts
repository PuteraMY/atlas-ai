import { pathToFileURL } from 'node:url';
import { cpus } from 'node:os';
import { corpus, cuts, splitSpec, type Episode } from './phase4d5-corpus';
import { shipped, chronoBaseline, verify, type Lane, type Samples } from './temporal-selector';
import { features, fitLinearOrNeural, fitBoosted, sigmoid, modelSpec, type Score } from './phase4d5-models';

export function proposal(samples: Samples, model: Score) {
  const ranked = features(samples).map((x, lane) => ({ lane: lane as Lane, score: sigmoid(model(x)) }))
    .sort((a, b) => b.score - a.score);
  return { lane: ranked[0].lane, confidence: ranked[0].score, margin: ranked[0].score - ranked[1].score };
}

type Proposal = ReturnType<typeof proposal>;
export function decide(samples: Samples, predict: () => Proposal, threshold: number) {
  const fallback = (reason: string, confidence: number | null = null) => ({ lane: null, final: chronoBaseline(samples), reason, confidence, evidence: null, explanation: null });
  try {
    const p = predict();
    if (![0, 1, 2].includes(p.lane) || ![p.confidence, p.margin].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) return fallback('invalid');
    if (p.confidence < threshold || p.margin < .05) return fallback('low-confidence', p.confidence);
    const evidence = verify(samples, p.lane + 1);
    if (!evidence || evidence.lane !== p.lane) return fallback('verification-rejected', p.confidence);
    return { lane: p.lane, final: p.lane, reason: 'accepted', confidence: p.confidence, evidence,
      explanation: `${evidence.check}: repeated ${evidence.citations[0].metric} breaches in bins ${evidence.citations.map(c => c.bin).join(' and ')}.` };
  } catch {
    return fallback('prediction-error');
  }
}

// Candidate contract for 4D-6 only. Do not retrofit the archived 4D-5 arm.
export function conservativeFallback(samples: Samples) {
  const recent = samples.slice(-3);
  const abstain = (reason: 'insufficient-evidence' | 'conflicting-evidence' | 'no-persistent-breach') =>
    ({ source: 'deterministic' as const, lane: null, reason, citations: [] });
  if (recent.length < 3 || recent.some(row => row.length !== cuts.length || Array.from(row).some((v, lane) =>
    typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (lane !== 0 && v > 100)))) {
    return abstain('insufficient-evidence');
  }
  const breached = cuts.map((cut, lane) => recent.some(row => row[lane]! > cut));
  if (breached.filter(Boolean).length > 1) return abstain('conflicting-evidence');
  const lane = breached.indexOf(true) as Lane | -1;
  if (lane === -1 || !recent.every(row => row[lane]! > cuts[lane]) || recent[2][lane]! < recent[0][lane]!) {
    return abstain('no-persistent-breach');
  }
  const evidence = verify(samples, lane + 1);
  if (!evidence || evidence.lane !== lane) return abstain('insufficient-evidence');
  return { source: 'deterministic' as const, ...evidence, reason: 'persistent-breach' as const };
}

// Reject conflicting or incomplete observations even when the ranker is confident.
// A verified proposal cannot override the evidence contract.
export function decideConservatively(samples: Samples, predict: () => Proposal, threshold: number) {
  const baseline = conservativeFallback(samples);
  const proposed = decide(samples, predict, threshold);
  return proposed.lane !== null && proposed.lane === baseline.lane
    ? { source: 'learned' as const, decision: proposed }
    : { source: 'deterministic' as const, decision: baseline };
}

export function calibrate(episodes: Episode[], model: Score) {
  const rows = episodes.map(e => ({ e, p: proposal(e.samples, model) }));
  const candidates = Array.from({ length: 100 }, (_, i) => i / 100).concat([Infinity]);
  const eligible = rows.filter(({ e }) => e.target !== null && verify(e.samples, e.target + 1)).length;
  const operatingPoints = candidates.map(threshold => {
    let accepted = 0, correct = 0, unsafe = 0;
    for (const { e, p } of rows) {
      if (p.confidence < threshold || p.margin < .05 || !verify(e.samples, p.lane + 1)) continue;
      accepted++;
      if (e.target === p.lane) correct++;
      if (e.target === null) unsafe++;
    }
    return { threshold, accepted, correct, unsafe, relevant: accepted ? correct / accepted : null, correctEligibleCoverage: correct / eligible };
  });
  // Select once on calibration: most correct verified accepts at >=95% relevance
  // and zero accepts on abstention targets. No qualifying point -> abstain all.
  return operatingPoints.filter(p => p.relevant !== null && p.relevant >= .95 && p.unsafe === 0)
    .sort((a, b) => b.correct - a.correct || a.accepted - b.accepted || b.threshold - a.threshold)[0] ?? operatingPoints.at(-1)!;
}

const ratio = (n: number, d: number) => d ? n / d : null;
const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];
function evaluate(episodes: Episode[], model?: Score, threshold = Infinity) {
  const rows = episodes.map(e => {
    const start = performance.now();
    const result = model ? decide(e.samples, () => proposal(e.samples, model), threshold) : null;
    const ms = performance.now() - start;
    const rules = shipped(e.samples), chrono = chronoBaseline(e.samples);
    const eligible = e.target !== null && !!verify(e.samples, e.target + 1);
    const multi = eligible && [1, 2, 3].filter(lane => verify(e.samples, lane)).length > 1;
    const grounded = !!result?.evidence && result.evidence.citations.length === 2 && result.lane !== null && result.evidence.citations.every((c, i, all) =>
      c.value === e.samples[c.bin]?.[result.lane!] && c.value > cuts[result.lane!] && (i === 0 || (c.bin > all[0].bin && c.bin === e.samples.length - 1)));
    return { e, result, ms, eligible, multi, grounded, rules, chrono };
  });
  function measure(group: typeof rows) {
    const count = (pred: (r: typeof rows[number]) => boolean) => group.filter(pred).length;
    const accuracy = (pick: (r: typeof rows[number]) => Lane | null) => ({ correct: count(r => pick(r) === r.e.target),
      wrongSelection: count(r => pick(r) !== null && pick(r) !== r.e.target), unsafe: count(r => pick(r) !== null && r.e.target === null),
      missedSelection: count(r => pick(r) === null && r.e.target !== null), correctAbstention: count(r => pick(r) === null && r.e.target === null) });
    const base = { total: group.length, actionable: count(r => r.e.target !== null), eligible: count(r => r.eligible), multi: count(r => r.multi),
      shipped: accuracy(r => r.rules), chronology: accuracy(r => r.chrono) };
    if (!model) return base;
    const raw = accuracy(r => r.result!.lane);
    const final = accuracy(r => r.result!.final);
    const accepted = count(r => r.result!.lane !== null);
    const reasons = Object.fromEntries(['accepted', 'low-confidence', 'verification-rejected', 'invalid', 'prediction-error'].map(reason => [reason, count(r => r.result!.reason === reason)]));
    const right = accepted - raw.wrongSelection;
    const acceptedRelevance = ratio(right, accepted);
    const eligibleCoverage = ratio(count(r => r.eligible && r.result!.lane !== null), base.eligible);
    const grounded = count(r => r.grounded);
    const exactFallback = count(r => r.result!.lane === null && r.result!.final === r.chrono);
    return { ...base, raw, final, accepted, acceptedRelevance, eligibleCoverage, correctEligibleCoverage: ratio(right, base.eligible),
      multiCoverage: ratio(count(r => r.multi && r.result!.lane !== null), base.multi), grounded, exactFallback, fallbackAttempts: group.length - accepted,
      reasons, localP95Ms: p95(group.map(r => r.ms)), gates: { relevance: acceptedRelevance !== null && acceptedRelevance >= .95,
        coverage: eligibleCoverage !== null && eligibleCoverage >= .8, grounding: accepted > 0 && grounded === accepted,
        zeroUnsafeLearned: raw.unsafe === 0, zeroUnsafeFinal: final.unsafe === 0, fallback: exactFallback === group.length - accepted,
        improvesBoth: final.correct > Math.max(base.shipped.correct, base.chronology.correct), httpP95: 'unverified' },
      pairedVsChronology: { wins: count(r => r.result!.final === r.e.target && r.chrono !== r.e.target),
        losses: count(r => r.result!.final !== r.e.target && r.chrono === r.e.target) } };
  }
  return { overall: measure(rows), families: Object.fromEntries([...new Set(episodes.map(e => e.family))].map(f => [f, measure(rows.filter(r => r.e.family === f))])) };
}

export function run() {
  const train = corpus('train'), calibration = corpus('calibration'), development = corpus('development'), shift = corpus('shift');
  const all = [...train, ...calibration, ...development, ...shift];
  if (new Set(all.map(e => JSON.stringify(e.samples))).size !== all.length) throw new Error('Duplicate episode observations');
  const rows = train.flatMap(e => features(e.samples).map((x, lane) => ({ x, y: Number(lane === e.target) })));
  const fitters = { logistic: () => fitLinearOrNeural(rows, 0), boosted: () => fitBoosted(rows), neural: () => fitLinearOrNeural(rows, modelSpec.hidden) };
  const models = Object.fromEntries(Object.entries(fitters).map(([name, fit]) => {
    const start = performance.now();
    const model = fit();
    const fitMs = performance.now() - start;
    const point = calibrate(calibration, model);
    return [name, { fitMs, calibration: { ...point, threshold: Number.isFinite(point.threshold) ? point.threshold : 'abstain-all' },
      development: evaluate(development, model, point.threshold), shift: evaluate(shift, model, point.threshold) }];
  }));
  const faultCases = [development.find(e => chronoBaseline(e.samples) !== null)!, development.find(e => chronoBaseline(e.samples) === null)!];
  const faults = faultCases.flatMap(e => [
    () => { throw new Error('injected'); },
    () => ({ lane: 0 as Lane, confidence: NaN, margin: 1 }),
    () => ({ lane: 0 as Lane, confidence: .1, margin: .1 }),
    ...[0, 1, 2].filter(l => !verify(e.samples, l + 1)).map(lane => () => ({ lane: lane as Lane, confidence: 1, margin: 1 })),
  ].map(predict => {
    const result = decide(e.samples, predict, .9);
    return { reason: result.reason, exact: result.lane === null && result.final === chronoBaseline(e.samples) };
  }));
  return { node: process.version, arch: process.arch, cpu: cpus()[0]?.model, logicalCpus: cpus().length, splitSpec, cases: all.length, modelSpec, faults, models };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(run(), null, 2));
