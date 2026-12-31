import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/solver.js';
import { axleLoads, envelope, TRUCK } from '../src/moving.js';
import { pratt } from '../src/presets.js';

test('an axle on a node puts its whole load on that node', () => {
  const { model, deck } = pratt();
  const loads = axleLoads(model.nodes, deck, 8, [{ offset: 0, load: 100 }]);
  assert.equal(loads.length, 1);
  assert.equal(loads[0].node, deck[2]);
  assert.equal(loads[0].fy, -100);
});

test('an axle between nodes splits by the lever rule', () => {
  const { model, deck } = pratt();
  const loads = axleLoads(model.nodes, deck, 9, [{ offset: 0, load: 100 }]);
  const byNode = Object.fromEntries(loads.map((l) => [l.node, l.fy]));
  assert.ok(Math.abs(byNode[deck[2]] + 75) < 1e-9);
  assert.ok(Math.abs(byNode[deck[3]] + 25) < 1e-9);
});

test('axles off the bridge carry nothing', () => {
  const { model, deck } = pratt();
  assert.equal(axleLoads(model.nodes, deck, -1).length, 0);
  const total = axleLoads(model.nodes, deck, 12).reduce((s, l) => s + l.fy, 0);
  assert.ok(Math.abs(total + TRUCK.reduce((s, a) => s + a.load, 0)) < 1e-9);
});

test('the envelope bounds the force at every truck position', () => {
  const { model, deck } = pratt();
  const env = envelope(model, deck, solve, { step: 1 });
  assert.ok(env.ok);
  const r = solve({ ...model, loads: axleLoads(model.nodes, deck, 13) });
  r.forces.forEach((N, i) => {
    assert.ok(N <= env.maxT[i] + 1e-6 && N >= env.maxC[i] - 1e-6);
  });
});
