// 2D pin-jointed truss analysis by the direct stiffness method.
//
// Model
//   nodes:    [{ x, y }]                  metres
//   members:  [{ a, b, E?, A? }]          node indices, E in kN/m², A in m²
//   supports: [{ node, x: bool, y: bool }] restrained directions
//   loads:    [{ node, fx, fy }]          kN (fy negative = downwards)
//
// Result
//   displacements: [{ ux, uy }]           metres
//   forces:        [N]                    kN, tension positive
//   stresses:      [σ]                    kN/m²
//   reactions:     [{ node, rx, ry }]     kN
import { zeros, solveLinear, SingularMatrixError } from './linalg.js';

export const DEFAULTS = Object.freeze({
  E: 200e6,   // structural steel, 200 GPa in kN/m²
  A: 0.005,   // 50 cm² cross-section
});

export function memberGeometry(nodes, m) {
  const p = nodes[m.a], q = nodes[m.b];
  const dx = q.x - p.x, dy = q.y - p.y;
  const L = Math.hypot(dx, dy);
  return { L, c: dx / L, s: dy / L };
}

/** Classic static determinacy count: m + r vs 2j. */
export function determinacy(model) {
  const j = model.nodes.length;
  const m = model.members.length;
  const r = model.supports.reduce((n, s) => n + (s.x ? 1 : 0) + (s.y ? 1 : 0), 0);
  const degree = m + r - 2 * j;
  return {
    m, r, j, degree,
    kind: degree < 0 ? 'unstable' : degree === 0 ? 'determinate' : 'indeterminate',
  };
}

export function validate(model) {
  const errors = [];
  const n = model.nodes.length;
  model.members.forEach((m, i) => {
    if (!(m.a >= 0 && m.a < n && m.b >= 0 && m.b < n)) errors.push(`Member ${i} references a missing node.`);
    else if (m.a === m.b) errors.push(`Member ${i} connects a node to itself.`);
    else if (memberGeometry(model.nodes, m).L < 1e-9) errors.push(`Member ${i} has zero length.`);
  });
  model.supports.forEach((s) => {
    if (!(s.node >= 0 && s.node < n)) errors.push(`A support references missing node ${s.node}.`);
  });
  model.loads.forEach((l) => {
    if (!(l.node >= 0 && l.node < n)) errors.push(`A load references missing node ${l.node}.`);
  });
  return errors;
}

export function solve(model, defaults = DEFAULTS) {
  const errors = validate(model);
  if (errors.length) return { ok: false, reason: 'invalid', errors };

  const { nodes, members, supports, loads } = model;
  const ndof = nodes.length * 2;
  const K = zeros(ndof, ndof);
  const F = new Float64Array(ndof);

  const geo = members.map((m) => memberGeometry(nodes, m));

  members.forEach((m, i) => {
    const { L, c, s } = geo[i];
    const k = ((m.E ?? defaults.E) * (m.A ?? defaults.A)) / L;
    const cc = k * c * c, cs = k * c * s, ss = k * s * s;
    const d = [2 * m.a, 2 * m.a + 1, 2 * m.b, 2 * m.b + 1];
    const ke = [
      [cc, cs, -cc, -cs],
      [cs, ss, -cs, -ss],
      [-cc, -cs, cc, cs],
      [-cs, -ss, cs, ss],
    ];
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) K[d[r]][d[q]] += ke[r][q];
  });

  for (const l of loads) {
    F[2 * l.node] += l.fx || 0;
    F[2 * l.node + 1] += l.fy || 0;
  }

  const fixed = new Uint8Array(ndof);
  for (const s of supports) {
    if (s.x) fixed[2 * s.node] = 1;
    if (s.y) fixed[2 * s.node + 1] = 1;
  }
  const free = [];
  for (let i = 0; i < ndof; i++) if (!fixed[i]) free.push(i);

  const Kff = free.map((r) => free.map((q) => K[r][q]));
  const Ff = free.map((r) => F[r]);

  let uf;
  try {
    uf = free.length ? solveLinear(Kff, Ff) : new Float64Array(0);
  } catch (err) {
    if (err instanceof SingularMatrixError) {
      return { ok: false, reason: 'mechanism', errors: ['The truss is unstable (a mechanism): add members or supports.'], determinacy: determinacy(model) };
    }
    throw err;
  }

  const U = new Float64Array(ndof);
  free.forEach((dof, i) => { U[dof] = uf[i]; });

  const forces = members.map((m, i) => {
    const { L, c, s } = geo[i];
    const EA = (m.E ?? defaults.E) * (m.A ?? defaults.A);
    const du = U[2 * m.b] - U[2 * m.a];
    const dv = U[2 * m.b + 1] - U[2 * m.a + 1];
    return (EA / L) * (c * du + s * dv);
  });
  const stresses = forces.map((N, i) => N / (members[i].A ?? defaults.A));

  // reactions R = K u - F at restrained DOFs
  const reactions = supports.map((s) => {
    const rx = dot(K[2 * s.node], U) - F[2 * s.node];
    const ry = dot(K[2 * s.node + 1], U) - F[2 * s.node + 1];
    return { node: s.node, rx: s.x ? rx : 0, ry: s.y ? ry : 0 };
  });

  const displacements = nodes.map((_, i) => ({ ux: U[2 * i], uy: U[2 * i + 1] }));
  const maxDisp = displacements.reduce((m, d) => Math.max(m, Math.hypot(d.ux, d.uy)), 0);

  return {
    ok: true,
    displacements, forces, stresses, reactions, maxDisp,
    lengths: geo.map((g) => g.L),
    determinacy: determinacy(model),
  };
}

function dot(row, v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += row[i] * v[i];
  return s;
}
