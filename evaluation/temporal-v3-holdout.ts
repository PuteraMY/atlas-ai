import type { Lane, Samples } from './temporal-selector';

// Synthetic qualification rubric: investigate the persistent leading signal when
// downstream breaches start later; abstain for co-onset or no current evidence.
// Six metric permutations per distinct shape. Do not use these cases for tuning.
const eligibleShapes = [
  ['..++++++', '.....+++', '........'],
  ['...+++++', '......++', '.......+'],
  ['..++++++', '++....++', '....+...'],
  ['.+++++++', '...+++++', '......++'],
  ['.?++++++', '....?+++', '..++....'],
  ['....++++', '......++', '++..++..'],
  ['...+++++', '.....+++', '...+.+++'],
  ['.....+++', '+++++.++', '........'],
];
const abstainShapes = [
  ['....++++', '....++++', '........'],
  ['.++++...', '...+++..', '........'],
  ['..?....+', '....?...', '.......+'],
];
const permutations: readonly (readonly Lane[])[] = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const normal = [230, 2, 62];
const breach = [350, 6, 83];
const steps = [13, .3, .6];

export const freshHoldout = [...eligibleShapes, ...abstainShapes].flatMap((shape, family) =>
  permutations.map((order, permutation) => {
    const samples: Samples = Array.from({ length: 8 }, (_, bin) => [0, 1, 2].map(lane => {
      const symbol = shape[order.indexOf(lane as Lane)][bin];
      if (symbol === '?') return null;
      return symbol === '+' ? breach[lane] + steps[lane] * (bin + family % 3) : normal[lane];
    }) as [number | null, number | null, number | null]);
    return { id: `v3-${family}-${permutation}`, samples, expected: family < eligibleShapes.length ? order[0] : null };
  }));
