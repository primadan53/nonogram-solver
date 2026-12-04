// Nonogram solver core: exact line DP (feasibility), propagation to a fixed
// point, probing (trial both values of an unknown cell and learn from the
// outcome), and depth-first search branching on the most constrained line.
// Plain JavaScript, no dependencies. All budgets are counted in work units
// (DP calls), never in wall-clock time, so two runs write the same bytes.
//
// Method (proven on this puzzle family by the kit's own reference solver):
// propagate -> probe every unknown cell (a trial that contradicts forces the
// other value; what both trials agree on is forced) -> branch on the first
// unknown cell of the line with the fewest unknowns, FILLED first.

export const U = 0; // unknown
export const F = 1; // filled
export const E = 2; // empty

// ---------------------------------------------------------------------------
// Per-puzzle scratch buffers, reused by every DP call (no allocation in loops).
// ---------------------------------------------------------------------------
export class Solver {
  constructor(puzzle) {
    this.p = puzzle;
    this.W = puzzle.width;
    this.H = puzzle.height;
    this.maxL = Math.max(this.W, this.H);
    this.maxK = 0;
    for (const c of [...puzzle.rows, ...puzzle.cols]) if (c.length > this.maxK) this.maxK = c.length;
    const W1 = this.maxL + 1;
    const K1 = this.maxK + 1;
    this.fFwd = new Uint8Array(K1 * W1); // feasibility forward table
    this.fBwd = new Uint8Array(K1 * W1); // feasibility backward table
    this.canF = new Uint8Array(this.maxL);
    this.canE = new Uint8Array(this.maxL);
    this.fillDiff = new Float64Array(this.maxL + 1);
    this.fp = new Int32Array(this.maxL + 1);
    this.ep = new Int32Array(this.maxL + 1);
    this.lineBuf = new Int8Array(this.maxL);
    this.outBuf = new Int8Array(this.maxL);
    this.work = 0; // DP calls spent
    this.maxWork = 0;
    this.timedOut = false;
  }

  // Prefix counts of FILLED / EMPTY in `line` (length L), into this.fp / this.ep.
  _prefix(line, L) {
    const fp = this.fp;
    const ep = this.ep;
    fp[0] = 0;
    ep[0] = 0;
    for (let i = 0; i < L; i++) {
      fp[i + 1] = fp[i] + (line[i] === F ? 1 : 0);
      ep[i + 1] = ep[i] + (line[i] === E ? 1 : 0);
    }
  }

  // Feasibility DP for one line. Writes forced cells into `out` (same length as
  // line). Returns false when no placement fits (contradiction).
  // Also fills this.canF / this.canE for the line.
  solveLine(line, clue, out) {
    const L = line.length;
    const k = clue.length;
    const W = L + 1;
    const fFwd = this.fFwd;
    const fBwd = this.fBwd;
    this._prefix(line, L);
    // IMPORTANT: fwd[j][0] (j>=1) and bwd[j][L] (j<k) are never written by
    // the DP loops below, but ARE read. The flat buffers are shared across
    // calls with different stride W (rows vs columns), so stale values from
    // a previous call would leak in as false "1"s. Force them to 0 here.
    for (let j = 1; j <= k; j++) fFwd[j * W] = 0;
    for (let j = 0; j < k; j++) fBwd[j * W + L] = 0;
    const fp = this.fp;
    const ep = this.ep;
    const noFilled = (a, b) => fp[b] - fp[a] === 0;
    const noEmpty = (a, b) => ep[b] - ep[a] === 0;
    for (let i = 0; i <= L; i++) fFwd[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W;
      const prev = (j - 1) * W;
      for (let i = 1; i <= L; i++) {
        let v = 0;
        if (line[i - 1] !== F) v = fFwd[base + i - 1];
        const s = i - len;
        if (v === 0 && s >= 0 && noEmpty(s, i)) {
          if (j === 1) v = fFwd[s];
          else if (s >= 1 && line[s - 1] !== F) v = fFwd[prev + s - 1];
        }
        fFwd[base + i] = v;
      }
    }
    if (fFwd[k * W + L] === 0) return false;
    for (let i = 0; i <= L; i++) fBwd[k * W + i] = noFilled(i, L) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W;
      const next = (j + 1) * W;
      for (let i = L - 1; i >= 0; i--) {
        let v = 0;
        if (line[i] !== F) v = fBwd[base + i + 1];
        const e = i + len;
        if (v === 0 && e <= L && noEmpty(i, e)) {
          if (j === k - 1) v = fBwd[k * W + e];
          else if (e < L && line[e] !== F) v = fBwd[next + e + 1];
        }
        fBwd[base + i] = v;
      }
    }
    for (let c = 0; c < L; c++) {
      if (line[c] === F) { this.canE[c] = 0; this.canF[c] = 1; continue; }
      if (line[c] === E) { this.canE[c] = 1; this.canF[c] = 0; continue; }
      let e = 0;
      for (let j = 0; j <= k; j++) {
        if (fFwd[j * W + c] === 1 && fBwd[j * W + c + 1] === 1) { e = 1; break; }
      }
      this.canE[c] = e;
    }
    // canF: mark every cell covered by some feasible block placement, once
    // over all (block, start) pairs, via a difference array.
    for (let c = 0; c <= L; c++) this.fillDiff[c] = 0;
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0 ? fFwd[s] : (s >= 1 && line[s - 1] !== F ? fFwd[j * W + s - 1] : 0);
        if (left === 0) continue;
        const e2 = s + len;
        const right = j === k - 1 ? fBwd[k * W + e2] : (e2 < L && line[e2] !== F ? fBwd[(j + 1) * W + e2 + 1] : 0);
        if (right === 0) continue;
        this.fillDiff[s] += 1;
        this.fillDiff[e2] -= 1;
      }
    }
    {
      let run = 0;
      for (let c = 0; c < L; c++) {
        run += this.fillDiff[c];
        this.canF[c] = run > 0 ? 1 : 0;
      }
    }
    for (let c = 0; c < L; c++) {
      if (line[c] !== U) { out[c] = line[c]; continue; }
      if (this.canF[c] && !this.canE[c]) out[c] = F;
      else if (this.canE[c] && !this.canF[c]) out[c] = E;
      else out[c] = U;
    }
    return true;
  }

  // Propagate to a fixed point. Returns 1 solved, 0 stuck, -1 contradiction.
  // When seedRow/seedCol are given (>= 0), only that row and column start
  // dirty: a trial that changed one cell only needs its two lines re-solved,
  // and the change cascades from there. This is what makes probing cheap.
  propagate(grid, seedRow = -1, seedCol = -1) {
    const { rows, cols } = this.p;
    const W = this.W;
    const H = this.H;
    const rowDirty = new Uint8Array(H);
    const colDirty = new Uint8Array(W);
    const rowQ = [];
    const colQ = [];
    if (seedRow < 0) {
      rowDirty.fill(1);
      colDirty.fill(1);
      for (let y = 0; y < H; y++) rowQ.push(y);
      for (let x = 0; x < W; x++) colQ.push(x);
    } else {
      rowDirty[seedRow] = 1;
      colDirty[seedCol] = 1;
      rowQ.push(seedRow);
      colQ.push(seedCol);
    }
    while (rowQ.length > 0 || colQ.length > 0) {
      while (rowQ.length > 0) {
        const y = rowQ.pop();
        rowDirty[y] = 0;
        let unk = 0;
        for (let x = 0; x < W; x++) {
          this.lineBuf[x] = grid[y * W + x];
          if (this.lineBuf[x] === U) unk++;
        }
        if (unk === 0) continue;
        if (++this.work > this.maxWork) { this.timedOut = true; return 0; }
        if (!this.solveLine(this.lineBuf.subarray(0, W), rows[y], this.outBuf)) return -1;
        for (let x = 0; x < W; x++) {
          if (this.outBuf[x] !== this.lineBuf[x]) {
            grid[y * W + x] = this.outBuf[x];
            if (!colDirty[x]) { colDirty[x] = 1; colQ.push(x); }
          }
        }
      }
      while (colQ.length > 0) {
        const x = colQ.pop();
        colDirty[x] = 0;
        let unk = 0;
        for (let y = 0; y < H; y++) {
          this.lineBuf[y] = grid[y * W + x];
          if (this.lineBuf[y] === U) unk++;
        }
        if (unk === 0) continue;
        if (++this.work > this.maxWork) { this.timedOut = true; return 0; }
        if (!this.solveLine(this.lineBuf.subarray(0, H), cols[x], this.outBuf)) return -1;
        for (let y = 0; y < H; y++) {
          if (this.outBuf[y] !== this.lineBuf[y]) {
            grid[y * W + x] = this.outBuf[y];
            if (!rowDirty[y]) { rowDirty[y] = 1; rowQ.push(y); }
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === U) return 0;
    return 1;
  }

  // Trial: copy the grid, fix one cell to a value, propagate.
  // Returns {status, grid}: 1 solved, 0 stuck (or timed out), -1 contradiction.
  // When timed out, the returned grid is a partial propagation and must NOT
  // be adopted as a forced outcome.
  trial(grid, cell, value) {
    const g = grid.slice();
    g[cell] = value;
    const st = this.propagate(g, (cell / this.W) | 0, cell % this.W);
    if (this.timedOut) return { status: 0, grid: g };
    return { status: st, grid: g };
  }

  // Probing: propagate, then for every unknown cell try both values.
  // - a trial that contradicts forces the other value (adopt that trial's grid);
  // - when neither contradicts, cells both trials agree on are forced;
  // - a trial that solves the puzzle ends the search.
  // Modifies grid in place. Returns 1 solved, 0 stuck, -1 contradiction.
  probe(grid) {
    let st = this.propagate(grid);
    if (this.timedOut || st !== 0) return st;
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== U) continue;
        if (this.timedOut) return 0;
        const a = this.trial(grid, cell, F);
        if (a.status === 1) { grid.set(a.grid); return 1; }
        if (this.timedOut) return 0;
        const b = this.trial(grid, cell, E);
        if (this.timedOut) return 0;
        if (b.status === 1 && a.status === -1) { grid.set(b.grid); return 1; }
        if (a.status === -1 && b.status === -1) return -1;
        let changed = false;
        if (a.status === -1) { grid.set(b.grid); changed = true; }
        else if (b.status === -1) { grid.set(a.grid); changed = true; }
        else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === U && a.grid[i] !== U && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            const r = this.propagate(grid);
            if (this.timedOut) return 0;
            if (r !== 0) return r;
          }
        }
        if (changed) moved = true;
      }
    }
    return 0;
  }

  // The unknown cell to branch on: the first unknown cell of the line
  // (row or column) with the fewest unknown cells.
  branchCell(grid) {
    const W = this.W;
    const H = this.H;
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) {
        if (grid[y * W + x] === U) { n++; if (first < 0) first = y * W + x; }
      }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) {
        if (grid[y * W + x] === U) { n++; if (first < 0) first = y * W + x; }
      }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  }

  // Depth-first search. Returns the solved grid, or null.
  dfs(grid) {
    const st = this.probe(grid);
    if (this.timedOut || st === -1) return null;
    if (st === 1) return grid;
    const cell = this.branchCell(grid);
    if (cell < 0) return null;
    for (const v of [F, E]) {
      const g2 = grid.slice();
      g2[cell] = v;
      const r = this.dfs(g2);
      if (r) return r;
      if (this.timedOut) return null;
    }
    return null;
  }

  solve(maxWork) {
    this.maxWork = maxWork;
    this.work = 0;
    this.timedOut = false;
    const grid = new Int8Array(this.W * this.H);
    const solved = this.dfs(grid);
    return { grid: solved ?? grid, solved: solved !== null, work: this.work, timedOut: this.timedOut };
  }
}

// ---------------------------------------------------------------------------
// Puzzle text in / solution text out.
// ---------------------------------------------------------------------------
export function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

export function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === F ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}
