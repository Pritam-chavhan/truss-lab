import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/solver.js';
import { checkMembers, firstFailure, eulerLoad, STEEL, tubeRadiusOfGyration } from '../src/design.js';
import { pratt } from '../src/presets.js';

test('Euler load falls with the square of length', () => {
  const a = eulerLoad(200e6, 0.005, 2), b = eulerLoad(200e6, 0.005, 4);
  assert.ok(Math.abs(a / b - 4) < 1e-12);
});

test('radius of gyration of the assumed tube grows with area', () => {
  assert.ok(tubeRadiusOfGyration(0.01) > tubeRadiusOfGyration(0.005));
});

test('tension member utilization is N / (fy A)', () => {
  const model = {
    nodes: [{ x: 0, y: 0 }, { x: 3, y: 0 }],
    members: [{ a: 0, b: 1 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 1, fx: 625, fy: 0 }],
  };
  const c = checkMembers(model, solve(model));
  assert.equal(c[0].mode, 'tension');
  assert.ok(Math.abs(c[0].util - 625 / (STEEL.fy * 0.005)) < 1e-12);
});

test('a long slender strut fails by buckling, not yield', () => {
  const model = {
    nodes: [{ x: 0, y: 0 }, { x: 12, y: 0 }],
    members: [{ a: 0, b: 1 }],
    supports: [{ node: 0, x: true, y: true }, { node: 1, x: false, y: true }],
    loads: [{ node: 1, fx: -100, fy: 0 }],
  };
  assert.equal(checkMembers(model, solve(model))[0].mode, 'buckling');
});

test('first failure load factor scales the load to exactly capacity', () => {
  const { model } = pratt();
  const r = solve(model);
  const f = firstFailure(checkMembers(model, r));
  assert.ok(f.member >= 0);
  const scaled = { ...model, loads: model.loads.map((l) => ({ ...l, fy: l.fy * f.loadFactor })) };
  const again = firstFailure(checkMembers(scaled, solve(scaled)));
  assert.ok(Math.abs(again.util - 1) < 1e-9);
});
