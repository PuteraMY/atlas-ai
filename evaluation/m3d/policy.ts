import type { SelectCheck } from '../../server/assessment';
import { incidentThresholds } from '../../src/engine';
import { checks } from '../adapters';

// Freeze this evaluation-only policy before authoring the held-out windows.
export const ranked: SelectCheck = async evidence => {
  const eligible = evidence.map(item => ({ item, ratio: item.value / incidentThresholds[item.metric] }))
    .filter(row => row.ratio >= 1).sort((a, b) => b.ratio - a.ratio);
  let selected = eligible[0];
  if (!selected) return null;
  const cpu = eligible.find(row => row.item.metric === 'cpu');
  if (eligible.length === 2 && cpu && eligible.some(row => row.item.metric === 'latency')) {
    selected = cpu;
  } else if (eligible.length > 1 && selected.ratio - eligible[1].ratio < 0.10) {
    return null;
  }
  return { check: checks[selected.item.metric], evidenceId: selected.item.id };
};
