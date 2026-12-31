import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve, determinacy, DEFAULTS } from '../src/solver.js';

const close = (a, b, tol = 1e-6, msg) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg ?? ''} expected ${b}, got ${a}`);

const EA = DEFAULTS.E * DEFAULTS.A;

// Triangle: A(0,0) pin, B(4,0) roller, C(2,2) apex, P down at C.
// Hand calc (method of joints): AC = BC = -P/√2 (compression), AB = +P/2 (tension),
// reactions P/2 each. Virtual work: δC = P(2√2 + 1)/EA.
function triangle(P = 100) {
  return {
    nodes: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 2 }],
    members: [{ a: 0, b: 1 }, { a: 0, b: 2 }, { a: 1, b: 2 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 2, fx: 0, fy: -P }],
  };
}

test('triangle truss member forces match method of joints', () => {
  const r = solve(triangle(100));
  assert.ok(r.ok);
  close(r.forces[0], 50, 1e-9, 'AB');
  close(r.forces[1], -100 / Math.SQRT2, 1e-9, 'AC');
  close(r.forces[2], -100 / Math.SQRT2, 1e-9, 'BC');
});

test('triangle truss reactions share the load equally', () => {
  const r = solve(triangle(100));
  close(r.reactions[0].ry, 50, 1e-9);
  close(r.reactions[1].ry, 50, 1e-9);
  close(r.reactions[0].rx, 0, 1e-9);
});

test('apex deflection matches the virtual work hand calculation', () => {
  const P = 100;
  const r = solve(triangle(P));
  close(-r.displacements[2].uy, (P * (2 * Math.SQRT2 + 1)) / EA, 1e-9);
});

test('single bar under axial load stretches by PL/EA', () => {
  const r = solve({
    nodes: [{ x: 0, y: 0 }, { x: 3, y: 0 }],
    members: [{ a: 0, b: 1 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 1, fx: 60, fy: 0 }],
  });
  close(r.forces[0], 60, 1e-9);
  close(r.displacements[1].ux, (60 * 3) / EA, 1e-9);
  close(r.stresses[0], 60 / DEFAULTS.A, 1e-9);
});

test('per-member E and A override the defaults', () => {
  const r = solve({
    nodes: [{ x: 0, y: 0 }, { x: 2, y: 0 }],
    members: [{ a: 0, b: 1, E: 70e6, A: 0.002 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 1, fx: 10, fy: 0 }],
  });
  close(r.displacements[1].ux, (10 * 2) / (70e6 * 0.002), 1e-9);
});

test('a square with no diagonal is reported as a mechanism', () => {
  const r = solve({
    nodes: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }],
    members: [{ a: 0, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 0 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 2, fx: 10, fy: 0 }],
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'mechanism');
});

test('adding the diagonal makes the square stable and determinate', () => {
  const model = {
    nodes: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }],
    members: [{ a: 0, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 0 }, { a: 0, b: 2 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 2, fx: 10, fy: 0 }],
  };
  assert.equal(determinacy(model).kind, 'determinate');
  const r = solve(model);
  assert.ok(r.ok);
  // Horizontal load at top right: top chord carries nothing at node 2 side,
  // diagonal resolves it. Check global horizontal equilibrium.
  close(r.reactions[0].rx, -10, 1e-9);
});

test('invalid models are rejected with readable errors', () => {
  const r = solve({ nodes: [{ x: 0, y: 0 }], members: [{ a: 0, b: 3 }], supports: [], loads: [] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'invalid');
  assert.match(r.errors[0], /missing node/);
});

test('indeterminate trusses solve and stay in equilibrium', () => {
  // Square with both diagonals (one redundant member)
  const model = {
    nodes: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }],
    members: [{ a: 0, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 0 }, { a: 0, b: 2 }, { a: 1, b: 3 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 3, fx: 0, fy: -40 }, { node: 2, fx: 0, fy: -40 }],
  };
  assert.equal(determinacy(model).kind, 'indeterminate');
  const r = solve(model);
  assert.ok(r.ok);
  close(r.reactions[0].ry + r.reactions[1].ry, 80, 1e-9);
  // symmetry: both diagonals carry the same force
  close(r.forces[4], r.forces[5], 1e-9);
});
