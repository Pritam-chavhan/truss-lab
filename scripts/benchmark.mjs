// Benchmark the GA on every level: `node scripts/benchmark.mjs [generations] [seeds]`.
// Prints a Markdown table used in the README.
import { LEVELS, levelModel, bridgeCost } from '../src/levels.js';
import { groundStructure, createEvolution } from '../src/evolve.js';
import { simulateCrossing } from '../src/crossing.js';
import { SOLUTIONS } from '../src/solutions.js';

const gens = Number(process.argv[2]) || 300;
const seeds = Number(process.argv[3]) || 3;

console.log(`| Level | Budget | Textbook truss | AI best (of ${seeds} runs) | AI vs textbook | Candidate beams | Time per run |`);
console.log('|---|---|---|---|---|---|---|');
for (const lv of LEVELS) {
  const { model, deck } = levelModel(lv);
  const reference = bridgeCost(SOLUTIONS[lv.id](model));
  const gs = groundStructure(model, deck, lv.ai || {});
  let best = Infinity, total = 0;
  for (let s = 1; s <= seeds; s++) {
    const t0 = performance.now();
    const evo = createEvolution(gs, { seed: s * 101, truckFactor: lv.truck });
    for (let g = 0; g < gens; g++) evo.step();
    total += performance.now() - t0;
    const b = evo.best;
    if (b.ok && simulateCrossing(b.model, deck, { factor: lv.truck }).passed) best = Math.min(best, b.cost);
  }
  const diff = Number.isFinite(best) ? `${Math.round((best / reference - 1) * 100)}%` : 'n/a';
  console.log(`| ${lv.title} | $${lv.budget} | $${reference} | ${Number.isFinite(best) ? '$' + Math.round(best) : 'none'} | ${diff} | ${gs.beams.length} | ${(total / seeds / 1000).toFixed(1)} s |`);
}
