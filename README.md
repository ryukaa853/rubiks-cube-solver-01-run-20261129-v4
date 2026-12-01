# rubiks-cube-solver-01-run-20261129-v4

A Kociemba two-phase Rubik's Cube solver, written from scratch in this session
for the make.fun Rubik's Cube solver bounty (29 November 2026 run).

## What it is

`main.ts` solves all 10 cubes of a set in one run (60 s wall, 1 CPU, 512 MB).
`solver.mjs` holds the whole solver: a cubie model, Kociemba coordinates, move
tables and pruning tables built by BFS, and two searches:

- **Kit-style search** (`solveCube`): iterative deepening over phase-1 depth;
  every phase-1 solution is tried in phase 2, keeping the shortest solution
  found within a node budget.
- **Targeted search** (`solveTargeted`): look for a solution of exactly a given
  total length, split by split (d1 phase-1 moves, d2 phase-2 moves).

Phase-1 pruning is the max of three pairwise projection tables — (twist,
slice), (flip, slice) and (twist, flip) — which is strictly stronger than the
kit baseline's two tables and is what makes the deep (13, 6) split affordable.
Phase-2 pruning is the max of (corner permutation, slice permutation, parity)
and (UR..DF edge coordinate, slice permutation, parity).

## Budgets (tuned on the practice set)

Kit-style node budget per cube: i001 5M, i002 20M, i003 20M, i004 20M, i005 5M,
i006 50M, i007 20M, i008 5M, i009 50M, i010 20M. Cubes still at 20 moves or
more then share a 100M-node targeted 19-move pass at the (13, 6) split — the
split where the practice set's 19-move solutions live (i009's and i003's 19s
are (13, 6); i005's is (11, 8)).

## Practice-set results (grade-local, official kit scorer)

| cube | par | moves | points (x1000) |
|------|-----|-------|----------------|
| i001 | 14  | 16    | 812500 |
| i002 | 15  | 19    | 698615 |
| i003 | 14  | 19    | 634349 |
| i004 | 14  | 20    | 592000 |
| i005 | 16  | 19    | 767313 |
| i006 | 14  | 19    | 634349 |
| i007 | 14  | 20    | 592000 |
| i008 | 15  | 19    | 698615 |
| i009 | 16  | 19    | 767313 |
| i010 | 15  | 20    | 650000 |
| **total** | | | **684705** |

Bar (v3 live entry): 675,609. This entry: **684,705** (+9,096). Two runs of
grade-local are byte-identical (deterministic: node budgets only, no clock).

## Determinism

Every limit is a node count. The program reads no wall clock, no environment
variable for variation, no randomness, no network. Table construction is BFS
from fixed starts; the searches are fixed-order DFS. Two executions on the
same set write the same bytes.

## History (what the earlier versions taught this one)

- v1 (670,078) / v2 (660,387, failed the bar): a 19-move solution needs the
  deep split — the cheap phase-1 depths (10–12) contain no 19 for the hard
  cubes.
- v3 (675,609): first version to reach 19 on i003/i005/i008/i009.
- v4: the third phase-1 pruning table (twist, flip) makes the (13, 6) split
  affordable — i002's 19, unreachable in 300M nodes before, is found in 96M —
  and the stronger pruning also lifts i006 and i009 to 19 inside the kit-style
  search at 50M nodes.

## Remaining levers (not taken)

- i004 / i007 / i010 at 20 moves (par 14/14/15): a 19 at the (13, 6) split
  would add +42,349 / +42,349 / +48,615, but each needs on the order of
  100M nodes and the 60 s wall does not fit all of them.
- 18-move solutions exist for every cube (the scrambles are 16–18 moves), but
  no 18 was found at the cheap splits (11, 12, 10); they live deeper still.

## Files

- `main.ts` — entry point (Node 22, `node /bot/main.ts`).
- `solver.mjs` — the solver (cube model, coordinates, tables, searches).
- `LICENSE` — MIT.
