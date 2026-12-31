// Member capacity checks: yield in tension, the lower of yield and
// Euler buckling in compression. Sections are assumed to be circular
// hollow tubes with wall thickness D/20, so a member's area alone fixes
// its radius of gyration. Simple, but it captures the key behaviour:
// long compression members are much weaker than short ones.

export const STEEL = Object.freeze({ fy: 250e3, E: 200e6 }); // kN/m²

export function tubeRadiusOfGyration(A) {
  // A ≈ π D t with t = D/20  →  D = sqrt(20A/π); r ≈ D / (2√2)
  const D = Math.sqrt((20 * A) / Math.PI);
  return D / (2 * Math.SQRT2);
}

export function eulerLoad(E, A, L) {
  const r = tubeRadiusOfGyration(A);
  return (Math.PI ** 2 * E * A * r * r) / (L * L);
}

/**
 * Utilization of each member (1.0 = at capacity) for a solved model.
 * Returns [{ util, mode: 'tension' | 'yield' | 'buckling', capacity }].
 */
export function checkMembers(model, result, material = STEEL, defaults = { A: 0.005 }) {
  return model.members.map((m, i) => {
    const A = m.A ?? defaults.A;
    const E = m.E ?? material.E;
    const N = result.forces[i];
    const Py = material.fy * A;
    if (N >= 0) return { util: N / Py, mode: 'tension', capacity: Py };
    const Pcr = eulerLoad(E, A, result.lengths[i]);
    const cap = Math.min(Py, Pcr);
    return { util: -N / cap, mode: Pcr < Py ? 'buckling' : 'yield', capacity: cap };
  });
}

/** Load factor at which the first member reaches capacity (linear elastic). */
export function firstFailure(checks) {
  let worst = -1, util = 0;
  checks.forEach((c, i) => { if (c.util > util) { util = c.util; worst = i; } });
  return { member: worst, util, loadFactor: util > 0 ? 1 / util : Infinity };
}
