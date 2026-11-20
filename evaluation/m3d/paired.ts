export type Pair = { stratum: string; cluster: string; control: boolean; treatment: boolean };
const draws = 10000;

function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Supplying ordered within-episode contrasts preserves the same cluster draws for each effect.
type Contrast = { stratum: string; cluster: string; delta: number };

export function clusterMean(pairs: Contrast[], scale = 1) {
  if (!pairs.length) throw new Error('Missing paired observations');
  const strata = new Map<string, Map<string, number[]>>();
  let totalDelta = 0;
  for (const row of pairs) {
    const delta = row.delta;
    totalDelta += delta;
    const clusters = strata.get(row.stratum) ?? new Map<string, number[]>();
    const cluster = clusters.get(row.cluster) ?? [];
    cluster.push(delta);
    clusters.set(row.cluster, cluster);
    strata.set(row.stratum, clusters);
  }
  const groups = [...strata.values()].map(clusters => {
    const members = [...clusters.values()];
    if (new Set(members.map(cluster => cluster.length)).size !== 1) throw new Error('Unequal cluster sizes within stratum');
    return members.map(cluster => cluster.reduce((sum, d) => sum + d, 0));
  });
  const random = seededRandom(20261120);
  const replicates = Array.from({ length: draws }, () => {
    let total = 0;
    for (const group of groups) {
      for (let i = 0; i < group.length; i++) total += group[Math.floor(random() * group.length)];
    }
    return scale * total / pairs.length;
  }).sort((a, b) => a - b);
  return {
    episodes: pairs.length, mean: scale * totalDelta / pairs.length,
    interval95: [replicates[Math.ceil(draws * 0.025) - 1], replicates[Math.ceil(draws * 0.975) - 1]],
  };
}

export function pairedMean(pairs: Contrast[]) {
  const { episodes, mean, interval95 } = clusterMean(pairs, 100);
  return { episodes, deltaPp: mean, interval95Pp: interval95 };
}

export function pairedDifference(pairs: Pair[]) {
  const wins = pairs.filter(p => p.treatment && !p.control).length;
  const losses = pairs.filter(p => p.control && !p.treatment).length;
  const estimate = pairedMean(pairs.map(p => ({ ...p, delta: Number(p.treatment) - Number(p.control) })));
  return { ...estimate, wins, losses, ties: pairs.length - wins - losses };
}
