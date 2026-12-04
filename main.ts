// Nonogram solver for make.fun "Build the best nonogram solver, 2 December 2026".
// Plain JavaScript in a .ts file (Node 22 strips types; this file uses no TS syntax).
// No dependencies, no network, no clock, no randomness: every budget is counted in
// work units (DP calls), so two executions write the same bytes.
//
// Method: exact line DP (forward/backward) -> propagation to a fixed point,
// then probing (trial both values of each unknown cell, learn forced cells
// from contradictions and from what both trials agree on) and depth-first
// search branching on the most constrained line. If the work budget runs
// out, the puzzle is answered with its best-effort grid (unknowns written
// empty) so the answer stays in the stated format.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Solver, readPuzzle, gridText } from './solver.mjs';

// Work budget, in DP calls, for the whole set of 10 puzzles. The per-puzzle
// caps below slice it by size; work left over by an easy puzzle rolls forward.
// Total is sized so the whole run stays well inside the 60 s limit
// (measured: ~15 us per DP call on medium puzzles, ~25 us on large ones).
// The 40-50 tier is the swing factor: practice mediums need 9k-76k work,
// but a generated medium needed 444k, so they get the biggest caps. The
// 60-70 tier never solves (not even at 5,000,000 work), so it gets a token
// cap that only bounds wall time.
const TOTAL_WORK = 1400000;
const CAP_SMALL = 50000; // max side <= 30
const CAP_MED = 600000; // max side <= 50
const CAP_LARGE = 50000; // max side > 50

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
let workLeft = TOTAL_WORK;
for (const id of ids) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const side = Math.max(puzzle.width, puzzle.height);
  const cap = side <= 30 ? CAP_SMALL : side <= 50 ? CAP_MED : CAP_LARGE;
  const budget = Math.min(cap, workLeft);
  const solver = new Solver(puzzle);
  const { grid, work } = solver.solve(Math.max(budget, 1000));
  workLeft -= work;
  if (workLeft < 0) workLeft = 0;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
