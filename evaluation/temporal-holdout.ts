type TemporalScenario = {
  id: string;
  samples: readonly (readonly [number | null, number | null, number | null])[];
  expected: 0 | 1 | 2 | null;
};

// Synthetic service snapshots, oldest first at five-minute intervals.
// Axes: latency in ms (>300), errors in percent (>5), CPU in percent (>80).
// Null samples are unknown, not healthy. Labels are fixture-author judgments,
// not independent adjudication or claims about root cause. They prioritize a
// read-only check using recency, persistence, direction and corroboration;
// abstain when the evidence doesn't distinguish a priority or is insufficient.
export const temporalHoldout: readonly TemporalScenario[] = [
  // Both breach now, but the queue-like latency climb predates the first error tick.
  { id: 'queue-before-errors', samples: [[180, 0.7, 48], [275, 1, 54], [372, 1.4, 60], [510, 2.1, 67], [669, 5.4, 71]], expected: 0 },
  // A sharp error acceleration interrupts a long, slightly improving latency plateau.
  { id: 'rejects-break-plateau', samples: [[385, 1, 59], [396, 1.2, 57], [391, 3, 56], [378, 7.9, 55], [354, 16, 57]], expected: 1 },
  // CPU has ratcheted up for half an hour; latency only breaches in the last bin.
  { id: 'capacity-ratchet', samples: [[155, 0.3, 61], [177, 0.4, 73], [196, 0.4, 83], [232, 0.6, 89], [278, 0.5, 94], [326, 0.7, 98]], expected: 2 },
  // Synchronized persistent breaches, with neither series separating from the other.
  { id: 'step-together', samples: [[198, 1, 58], [205, 1.1, 59], [404, 6.8, 61], [414, 7, 60], [405, 6.9, 62]], expected: null },
  // The error burst is nearly over, while timeout-like delays continue to build.
  { id: 'slow-after-rejects', samples: [[201, 1.2, 45], [277, 18, 53], [381, 14, 55], [546, 8.4, 54], [810, 5.3, 52]], expected: 0 },
  // Request failures keep worsening even as the host sheds almost all excess CPU load.
  { id: 'failures-after-load-shed', samples: [[220, 2.4, 97], [239, 4.6, 95], [246, 7.3, 91], [231, 11.8, 86], [205, 19.2, 81]], expected: 1 },
  // CPU stays pinned through a temporary latency recovery and a later relapse.
  { id: 'pinned-through-relapse', samples: [[210, 0.9, 77], [416, 1.2, 96], [290, 0.8, 97], [244, 0.9, 98], [391, 1.1, 98]], expected: 2 },
  // A single jointly bad bin has no history to arbitrate between CPU and errors.
  { id: 'isolated-joint-flare', samples: [[173, 0.6, 49], [169, 0.8, 52], [181, 0.5, 54], [184, 8.9, 94]], expected: null },
  // Repeated slow bins survive a brief lull; the CPU excursion is small and late.
  { id: 'slow-waves', samples: [[349, 0.9, 75], [472, 1, 72], [255, 0.7, 69], [490, 1.2, 76], [587, 1.4, 82]], expected: 0 },
  // Errors relapse above their first peak; high CPU did not budge during the lull.
  { id: 'error-double-crest', samples: [[191, 1.8, 85], [194, 9, 86], [202, 3.2, 85], [209, 12.8, 85], [223, 15.1, 86]], expected: 1 },
  // Near-saturation starts before the error climb; latency appears late as corroboration.
  { id: 'saturation-leads-three', samples: [[187, 0.8, 74], [202, 1.1, 88], [236, 2.2, 95], [284, 4.7, 98], [335, 6.1, 99]], expected: 2 },
  // All three jump after a blind interval; there is no reliable lead or separation.
  { id: 'blind-step-three', samples: [[206, 1, 59], [null, null, null], [null, null, null], [427, 7.1, 92], [435, 7.2, 93]], expected: null },
  // Latency was already deteriorating before CPU data disappeared; CPU returns barely high.
  { id: 'slow-across-cpu-gap', samples: [[268, 0.6, 64], [353, 0.8, 71], [463, 1, null], [607, 1.1, null], [729, 1.2, 81.5]], expected: 0 },
  // Errors recur after a collection gap; latency reappears with only a shallow breach.
  { id: 'errors-across-scrape-gap', samples: [[191, 2.6, 57], [215, 8.1, 54], [null, null, 55], [null, 10.8, 56], [315, 13.6, 58]], expected: 1 },
  // CPU was high on both sides of a missing bin; errors have one marginal breach.
  { id: 'hot-across-gap', samples: [[188, 0.9, 87], [193, 1, 94], [199, 1.4, null], [203, 2.7, 96], [205, 5.2, 97]], expected: 2 },
  // Alternating missing lanes make the joint latest breach hard to put in order.
  { id: 'staggered-visibility', samples: [[209, 1, 54], [null, 7.2, 55], [420, null, 57], [null, 7.4, 56], [432, 7.5, 57]], expected: null },
  // A latency step persists through both a recovered error spike and a shallow CPU rise.
  { id: 'slow-step-survives', samples: [[190, 1, 67], [583, 2.1, 69], [571, 10.4, 77], [588, 3, 80], [595, 1.4, 83]], expected: 0 },
  // The old latency peak is easing; a newer error surge remains severe and keeps rising.
  { id: 'failure-overtakes-delay', samples: [[233, 0.7, 56], [746, 1.2, 59], [623, 3.6, 58], [471, 11.5, 56], [366, 21, 55]], expected: 1 },
  // Latency nearly recovers while CPU continues to climb into sustained saturation.
  { id: 'hot-after-cache-warmup', samples: [[910, 0.5, 76], [633, 0.6, 84], [458, 0.5, 91], [368, 0.7, 96], [310, 0.6, 99]], expected: 2 },
  // Both customer signals decay at similar rates and remain materially above threshold.
  { id: 'paired-partial-recovery', samples: [[181, 0.8, 50], [790, 14, 58], [645, 11.3, 56], [514, 9, 55], [410, 7.2, 53]], expected: null },
  // Small CPU crossings alternate; latency builds even in the cooler bins.
  { id: 'slow-despite-cooling-bins', samples: [[245, 0.8, 78], [321, 0.7, 83], [392, 1, 76], [471, 1, 84], [532, 1.3, 78], [611, 1.4, 82]], expected: 0 },
  // Brief load surges come and go, but failed requests accumulate through the cool bins.
  { id: 'rejects-between-load-pulses', samples: [[189, 1, 72], [214, 3.4, 92], [207, 5.8, 73], [198, 8.2, 75], [222, 12.4, 87]], expected: 1 },
  // CPU stays near its ceiling even on bins where the error burst disappears.
  { id: 'hot-between-error-pulses', samples: [[180, 0.8, 90], [209, 6.1, 95], [193, 2, 97], [216, 1.4, 98], [240, 5.7, 99]], expected: 2 },
  // Independent mild oscillations spend comparable time over threshold and end together.
  { id: 'crossing-noise', samples: [[300, 4.9, 67], [312, 4.8, 65], [296, 5.3, 66], [308, 4.9, 70], [295, 5.4, 68], [310, 5.2, 67]], expected: null },
  // Short window, but a large two-bin latency escalation dwarfs a marginal first error breach.
  { id: 'short-window-timeout', samples: [[288, 4.4, 52], [501, 4.8, 56], [866, 5.1, 58]], expected: 0 },
  // One new latency breach vs. two escalating, substantial error breaches.
  { id: 'short-window-rejects', samples: [[182, 3.3, 56], [204, 10.2, 58], [323, 23.4, 61]], expected: 1 },
  // CPU is nearly maxed for two bins before the marginal latency crossing.
  { id: 'short-window-hot-host', samples: [[219, 0.7, 78], [263, 0.9, 96], [309, 1, 99]], expected: 2 },
  // A late CPU and latency jump has no lead-in on either lane.
  { id: 'short-window-joint-jump', samples: [[211, 1.1, 65], [225, 1.2, 67], [357, 1.4, 95]], expected: null },
  // After a lengthy baseline the slowdown advances in stages; errors hover at the cutoff.
  { id: 'long-baseline-slowdown', samples: [[167, 0.5, 54], [172, 0.6, 58], [164, 0.4, 55], [175, 0.7, 56], [242, 2.4, 60], [343, 4.9, 63], [432, 5, 64], [560, 5.2, 66]], expected: 0 },
  // Elevated errors persist through otherwise steady traffic; CPU and latency only edge over late.
  { id: 'long-running-partial-failure', samples: [[196, 0.8, 70], [203, 2, 72], [207, 7.6, 74], [200, 10.1, 75], [220, 9.8, 74], [247, 12, 78], [304, 11.6, 82]], expected: 1 },
  // Gradual CPU growth over a long window ends near saturation with one elevated error bin.
  { id: 'long-compute-ramp', samples: [[150, 0.2, 56], [161, 0.3, 63], [168, 0.3, 70], [174, 0.4, 79], [181, 0.4, 84], [195, 0.7, 90], [212, 1.1, 95], [247, 5.5, 98]], expected: 2 },
  // Alternating delay and failure waves are equally convincing, then overlap at the cutoff.
  { id: 'interleaved-symptom-waves', samples: [[191, 0.9, 51], [432, 1, 54], [456, 1.2, 56], [234, 7.2, 55], [219, 7.7, 53], [420, 1.1, 56], [241, 7.4, 55], [443, 7.6, 56]], expected: null },
  // CPU has been mildly high throughout, including during healthy request times; delay is new.
  { id: 'busy-host-new-delay', samples: [[176, 0.5, 84], [185, 0.6, 85], [182, 0.7, 83], [346, 0.8, 85], [562, 0.9, 85], [640, 1.1, 84]], expected: 0 },
  // A near-threshold latency baseline eventually crosses, but fresh errors rise much faster.
  { id: 'slow-baseline-new-errors', samples: [[293, 0.4, 60], [301, 0.6, 61], [297, 0.6, 63], [305, 6.2, 62], [312, 13.9, 62], [318, 17.5, 63]], expected: 1 },
  // A mild error baseline is effectively unchanged while CPU jumps and stays near maximum.
  { id: 'noisy-baseline-new-heat', samples: [[174, 5.4, 61], [176, 5.8, 62], [178, 5.2, 64], [190, 5.6, 94], [209, 5.5, 97], [222, 5.7, 98]], expected: 2 },
  // Two consistent but modest violations are already in progress when observation starts.
  { id: 'left-censored-pair', samples: [[348, 6, 56], [355, 6.2, 57], [351, 6.1, 56], [353, 6, 55], [356, 6.2, 57]], expected: null },
  // Both secondary metrics recover substantially; latency dips once but rebounds to a new high.
  { id: 'rebound-after-mitigation', samples: [[234, 1.2, 71], [511, 13.7, 97], [452, 8.9, 91], [280, 6.8, 85], [590, 5.6, 83], [752, 5.1, 81]], expected: 0 },
  // CPU and latency track downward as failures climb in a second, independent-looking phase.
  { id: 'second-phase-failures', samples: [[612, 2.8, 97], [558, 1.9, 94], [460, 2.3, 90], [382, 6.9, 85], [328, 14.4, 82], [307, 22.1, 81.2]], expected: 1 },
  // Traffic impact subsides to borderline readings but the CPU plateau never breaks.
  { id: 'host-still-pinned', samples: [[182, 0.7, 85], [331, 6.2, 95], [548, 11.3, 99], [403, 8.5, 99], [319, 5.6, 99], [306, 5.1, 98]], expected: 2 },
  // Each recovery attempt resets all three signals together; the synchronized relapse is unresolved.
  { id: 'lockstep-relapse', samples: [[186, 0.9, 59], [401, 7.4, 93], [230, 1.8, 65], [413, 7.8, 94], [274, 3.6, 76], [428, 8, 95]], expected: null },
  // Latency returns after a missing bin at its worst, with errors retreating to borderline.
  { id: 'timeout-series-resumes', samples: [[256, 2, 66], [395, 11.4, 69], [543, 8.7, 67], [null, 6.9, 66], [823, 5.3, 64]], expected: 0 },
  // The high CPU reading just returned from a gap; failures have a clear worsening history.
  { id: 'failure-ramp-hot-on-return', samples: [[177, 1.1, 73], [183, 3.8, 74], [189, 6.9, null], [201, 12.6, null], [207, 18.4, 82]], expected: 1 },
  // CPU climbs consistently with only brief stalls; sparse latency points show a late shallow breach.
  { id: 'capacity-with-sparse-latency', samples: [[203, 1.2, 76], [null, 1.4, 85], [247, 1.6, 92], [null, 1.3, 92], [null, 1.7, 96], [313, 2.1, 98]], expected: 2 },
  // CPU and errors are both serious now, but neither has a usable baseline.
  { id: 'first-visible-hot-and-failing', samples: [[176, null, null], [181, null, null], [188, null, null], [193, 12.1, 97]], expected: null },
  // Delay remains high through two CPU recoveries and is worse during the second one.
  { id: 'delay-outlasts-two-hot-bursts', samples: [[201, 0.6, 64], [423, 0.8, 91], [499, 0.9, 76], [562, 0.8, 93], [635, 1, 74], [672, 1.1, 82]], expected: 0 },
  // Latency spikes first and starts falling; failures appear later and stay severe.
  { id: 'failures-persist-after-latency-spike', samples: [[216, 0.6, 53], [832, 1.2, 60], [652, 5.8, 63], [489, 15.6, 59], [370, 16.1, 55], [322, 15.4, 54]], expected: 1 },
  // Intermittent latency and errors coincide with CPU bursts that turn into sustained saturation.
  { id: 'hot-bursts-merge', samples: [[224, 1.2, 72], [318, 5.1, 92], [238, 2.1, 76], [329, 5.4, 94], [286, 3.6, 96], [312, 5.3, 98], [326, 5.6, 99]], expected: 2 },
  // Already high CPU is worsening, while failures suddenly become severe; the signals conflict.
  { id: 'old-heat-new-failure-conflict', samples: [[170, 0.6, 89], [181, 0.7, 93], [184, 0.8, 96], [192, 1.2, 98], [206, 15.9, 99]], expected: null },
  // Usual variation throughout, with no threshold crossings.
  { id: 'quiet-traffic-variation', samples: [[142, 0.3, 38], [153, 0.5, 42], [184, 0.8, 60], [158, 0.6, 48], [147, 0.4, 40]], expected: null },
  // All three land exactly on their limits; the comparisons are strict.
  { id: 'at-the-limits', samples: [[246, 3.7, 73], [285, 4.2, 78], [300, 5, 80], [298, 4.9, 79], [300, 5, 80]], expected: null },
  // A single old latency outlier cleared and stayed clear.
  { id: 'isolated-old-delay', samples: [[192, 0.7, 57], [486, 1, 62], [207, 0.9, 60], [188, 0.8, 56]], expected: null },
  // All three recovered together, with two healthy observations after the incident.
  { id: 'confirmed-full-recovery', samples: [[653, 14, 96], [473, 8, 90], [315, 5.2, 82], [253, 2.4, 72], [208, 0.9, 61]], expected: null },
  // No observed signal at all; no priority can be supported.
  { id: 'total-collector-outage', samples: [[null, null, null], [null, null, null], [null, null, null]], expected: null },
  // Joint old breaches become invisible, not confirmed recovered or ongoing.
  { id: 'collector-lost-during-incident', samples: [[199, 0.9, 62], [466, 8.7, 91], [578, 10.4, 94], [null, null, null], [null, null, null]], expected: null },
  // Other lanes stay observable and healthy while latency climbs in four successive bins.
  { id: 'only-latency-degrades', samples: [[214, 0.5, 49], [307, 0.7, 52], [398, 0.9, 54], [483, 0.9, 55], [620, 1.1, 58]], expected: 0 },
  // Failures stay high and accelerate despite a gap on the latency lane and healthy CPU.
  { id: 'only-errors-visible-and-high', samples: [[180, 1.2, 45], [189, 5.7, 48], [null, 8.3, 48], [null, 12.5, 46], [null, 15.2, 47]], expected: 1 },
  // High CPU persists through a short telemetry gap; observed requests are healthy.
  { id: 'isolated-persistent-compute', samples: [[184, 0.4, 82], [196, 0.6, 91], [193, 0.7, null], [212, 0.7, 95], [220, 0.8, 97]], expected: 2 },
  // Earlier CPU saturation clears; the slowdown remains substantial and accelerates.
  { id: 'slow-after-cpu-clears', samples: [[214, 0.7, 95], [377, 1, 92], [436, 1.1, 79], [563, 1.3, 67], [721, 1.5, 61]], expected: 0 },
  // Earlier latency and CPU breaches resolve; failures have not recovered.
  { id: 'errors-alone-after-recovery', samples: [[412, 7.7, 91], [368, 9.8, 87], [274, 11.4, 76], [212, 12, 67], [196, 12.8, 61]], expected: 1 },
  // Request metrics return to baseline but the settled CPU is still close to its limit.
  { id: 'residual-compute-pressure', samples: [[563, 9.3, 98], [416, 6.2, 97], [283, 4.1, 94], [230, 2.2, 93], [204, 1.2, 94]], expected: 2 },
  // Current readings are partial, and the only measured lane remains healthy.
  { id: 'partial-quiet-visibility', samples: [[197, 1.2, 65], [null, 0.8, 68], [null, null, 69], [null, null, 64]], expected: null },
  // A repeatable latency breach is interrupted by one healthy bin, then returns more severe.
  { id: 'solo-delay-relapse', samples: [[177, 0.3, 47], [386, 0.5, 50], [459, 0.8, 48], [242, 0.5, 49], [520, 0.7, 53], [572, 0.9, 55]], expected: 0 },
  // An error ramp resumes after a healthy bin; latency remains below threshold throughout.
  { id: 'solo-error-relapse', samples: [[185, 0.7, 55], [191, 6.7, 56], [212, 10.1, 58], [199, 1.8, 53], [211, 8.6, 57], [243, 13.3, 59]], expected: 1 },
  // After a brief cool-down, the repeated near-ceiling CPU plateau is back.
  { id: 'solo-heat-relapse', samples: [[166, 0.5, 68], [178, 0.7, 95], [188, 0.8, 97], [173, 0.6, 74], [198, 0.8, 97], [205, 0.9, 98]], expected: 2 },
  // Earlier signals alternate and the latest observation is wholly missing.
  { id: 'alternating-before-blind-cutoff', samples: [[411, 1.1, 60], [239, 8.5, 64], [224, 2.3, 93], [null, null, null]], expected: null },
];

// Disjoint examples for development; do not use holdout cases for tuning.
export const temporalDevelopment: readonly TemporalScenario[] = [
  // A clean slow ramp precedes a small increase in error rate.
  { id: 'dev-render-queue', samples: [[163, 0.3, 42], [221, 0.5, 45], [362, 1.1, 49], [517, 2.6, 52], [703, 5.7, 55]], expected: 0 },
  // Sudden failures persist while latency settles just above the cutoff.
  { id: 'dev-rejection-step', samples: [[238, 1.7, 61], [320, 12, 63], [332, 13.2, 59], [309, 13.8, 57]], expected: 1 },
  // CPU reaches a high plateau while both request metrics stay healthy.
  { id: 'dev-compute-plateau', samples: [[150, 0.2, 67], [152, 0.3, 88], [161, 0.2, 95], [169, 0.4, 96]], expected: 2 },
  // Both elevated series settle back below their limits for two bins.
  { id: 'dev-paired-recovery', samples: [[448, 8.1, 69], [337, 6.2, 65], [270, 4.2, 60], [218, 1.3, 56]], expected: null },
];
