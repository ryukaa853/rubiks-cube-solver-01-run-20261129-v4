// rubiks-cube-solver-01-run-20261129-v4: entry point.
//
// One run over the whole set (10 cubes, i001..i010): init the tables once, then
// solve each cube with a fixed node budget. The budget is a solver parameter
// tuned on the practice set (see README.md): most cubes get a kit-style
// two-phase search; cubes that still sit at 20 moves or more then get a
// targeted 19-move search at the (13, 6) split — the split where the practice
// set's 19-move solutions live — out of one shared node budget.
//
// Deterministic: every limit is a node count, never the wall clock, so two runs
// write identical bytes. No network, no environment reads, no randomness.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cubeFromFacelets, initTables, solveCube, solveTargeted, moveName } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Kit-style node budget per cube index (i001..i010), tuned on the practice set. */
const BUDGETS = [5_000_000, 20_000_000, 20_000_000, 20_000_000, 5_000_000, 50_000_000, 20_000_000, 5_000_000, 50_000_000, 20_000_000];
const DEFAULT_BUDGET = 20_000_000;
/** Shared node budget for the targeted 19-move pass (split d1=13, d2=6). */
const TARGETED_TOTAL = 100_000_000;

initTables();

const ids = readdirSync(I).sort();
const best = new Map();
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const budget = BUDGETS[k] ?? DEFAULT_BUDGET;
  const sol = solveCube(cube, { nodes: budget });
  best.set(id, sol.moves);
}

// Targeted 19-move pass: cubes still at 20 moves or more, in index order, share
// one node budget over the (13, 6) split. Keep whichever solution is shorter.
let targetedLeft = TARGETED_TOTAL;
for (const id of ids) {
  const cur = best.get(id);
  if (cur !== null && cur.length < 20) continue;
  if (targetedLeft <= 0) break;
  const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const sol = solveTargeted(cube, 19, { nodes: targetedLeft, splitList: [13] });
  targetedLeft -= sol.nodes;
  if (sol.moves !== null && (cur === null || sol.moves.length < cur.length)) best.set(id, sol.moves);
}

for (const id of ids) {
  const moves = best.get(id);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
