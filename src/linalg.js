// Dense linear algebra helpers used by the stiffness solver.
// Systems in a hand-drawn truss stay small (a few hundred DOF at most),
// so a dense Gaussian elimination with partial pivoting is fast and simple.

export function zeros(n, m) {
  const rows = new Array(n);
  for (let i = 0; i < n; i++) rows[i] = new Float64Array(m);
  return rows;
}

/**
 * Solve A x = b in place copies. Throws SingularMatrixError when the
 * system has no unique solution (for a truss: a mechanism).
 */
export function solveLinear(A, b, tol = 1e-9) {
  const n = b.length;
  const M = A.map((row) => Float64Array.from(row));
  const x = Float64Array.from(b);

  // scale for a relative singularity tolerance
  let maxAbs = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) maxAbs = Math.max(maxAbs, Math.abs(M[i][j]));
  const eps = tol * (maxAbs || 1);

  for (let k = 0; k < n; k++) {
    let p = k;
    let best = Math.abs(M[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(M[i][k]);
      if (v > best) { best = v; p = i; }
    }
    if (best <= eps) throw new SingularMatrixError(k);
    if (p !== k) {
      [M[p], M[k]] = [M[k], M[p]];
      [x[p], x[k]] = [x[k], x[p]];
    }
    const pivot = M[k][k];
    for (let i = k + 1; i < n; i++) {
      const f = M[i][k] / pivot;
      if (f === 0) continue;
      const Ri = M[i], Rk = M[k];
      for (let j = k; j < n; j++) Ri[j] -= f * Rk[j];
      x[i] -= f * x[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

export class SingularMatrixError extends Error {
  constructor(index) {
    super(`Stiffness matrix is singular near equation ${index}: the structure is a mechanism.`);
    this.name = 'SingularMatrixError';
    this.index = index;
  }
}
