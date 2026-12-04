# nonogram-solver

A fast, dependency-free nonogram solver written for the
[make.fun](https://make.fun) bounty
**"Build the best nonogram solver, 2 December 2026"**
(`nonogram-solver-01-run-20261202`).

It answers all 10 puzzles of a set in one run, in well under the 60-second
limit, deterministically (two runs write byte-identical output).

## How it works

1. **Exact line solving** — forward/backward feasibility DP over each row and
   column, forcing every cell that is filled (or empty) in all consistent
   placements of its line.
2. **Propagation** — a dirty-line worklist drives line solving to a fixed
   point. Trials seed propagation with only the changed cell's row and column,
   so a trial re-solves just the lines it can affect.
3. **Probing** — every unknown cell is tried both filled and empty:
   a trial that contradicts forces the other value (the trial's whole
   propagated grid is adopted), and cells both trials agree on are forced.
   Probing repeats until a full pass moves nothing.
4. **Depth-first search** — when probing stalls, branch on the first unknown
   cell of the line with the fewest unknowns, filled first, and recurse.

All budgets are counted in DP calls, never in wall-clock time, so the
program is deterministic: no randomness, no clock reads, no environment
reads. If a puzzle's budget runs out, it is answered with its best-effort
grid (unknowns written empty) so the output always stays in the required
format.

## Files

| File | What it is |
| --- | --- |
| `main.ts` | Entry point: reads `MAKEFUN_INPUT_DIR/<id>/puzzle.txt` for every id, writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt`. Plain JavaScript in a `.ts` file (Node 22 strips types); no dependencies. |
| `solver.mjs` | The solver core: line DP, propagation, probing, search, puzzle I/O. |

## Scores (practice set, kit scorer)

Measured on this VM with the kit's own scorer
(`program/scorer/score.ts`, practice set):

| Instance | Size | Result | Work (DP calls) | Time |
| --- | --- | --- | --- | --- |
| i001 | 22×17 | solved | 128 | ~7 ms |
| i002 | 23×20 | solved | 642 | ~13 ms |
| i003 | 30×24 | solved | 265 | ~5 ms |
| i004 | 26×21 | solved | 237 | ~3 ms |
| i005 | 44×43 | solved | 76,232 | ~1.2 s |
| i006 | 49×40 | solved | 8,786 | ~0.15 s |
| i007 | 61×66 | not solved (budget) | 50,000 (cap) | ~1.4 s |
| i008 | 60×67 | not solved (budget) | 50,000 (cap) | ~1.3 s |
| i009 | 65×69 | not solved (budget) | 50,000 (cap) | ~1.4 s |
| i010 | 65×68 | not solved (budget) | 50,000 (cap) | ~1.4 s |
| **Total** | | **score 600,000 / 1,000,000** | **~290,000** | **~7 s** |

The make.fun house baseline (`line-guess 1.0.0`) scores **200,000** on the
same practice set, so this entry beats it by 3×. Two runs of the program
write byte-identical output (determinism verified).

### Generalisation (unseen sets, generated with the kit's own generator)

The final scored set is drawn unseen, so the solver was also tested on
three extra generated sets of the same tier mix:

| Set | Score | Solved |
| --- | --- | --- |
| practice | 600,000 | i001–i006 |
| gen-1 | 500,000 | i001–i004, i006 (i005 needs 1,594,256 work — above its cap) |
| gen-2 | 600,000 | i001–i006 |
| gen-3 | 600,000 | i001–i006 |

The four small puzzles (15–30) solve on every set (16/16). The two
40–50 puzzles solve on 7 of 8 sets-puzzles. The four 60–70 puzzles do not
solve on any set: after propagation ~4,000 cells stay unknown, the most
constrained line still has ~346,000 placements, and probing forces ~1 cell
per full pass — so they are left at a token budget and answered
best-effort. Budgets are split accordingly: the 40–50 tier gets the
biggest caps (600,000 each), the 60–70 tier gets a token cap (50,000
each), total work 1,400,000, worst-case wall time ~21 s on this VM —
well inside the 60 s limit.

## Running it

```sh
MAKEFUN_INPUT_DIR=<input-dir> MAKEFUN_OUTPUT_DIR=<output-dir> node main.ts
```

`node` 22 is required (the entry point is a `.ts` file run directly).
No install step, no network access, no files read outside the input and
output directories.

## Reproducing the score

With the bounty kit unpacked next to this repo as `kit/`:

```sh
MAKEFUN_INPUT_DIR=kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR=kit/practice/reference \
  MAKEFUN_SCORES_DIR=scores node kit/program/scorer/score.ts
```

## Licence

MIT — see `LICENSE`.
