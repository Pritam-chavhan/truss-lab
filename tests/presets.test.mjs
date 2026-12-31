import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve, determinacy } from '../src/solver.js';
import { PRESETS, pratt, howe, warren } from '../src/presets.js';

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `expected ${b}, got ${a}`);
const findMember = (model, a, b) => model.members.findIndex((m) => (m.a === a && m.b === b) || (m.a === b && m.b === a));

for (const [key, make] of Object.entries(PRESETS)) {
  test(`${key}: statically determinate, stable and in equilibrium`, () => {
    const { model } = make();
    assert.equal(determinacy(model).kind, 'determinate');
    const r = solve(model);
    assert.ok(r.ok, r.errors?.join());
    const total = model.loads.reduce((s, l) => s + l.fy, 0);
    const ry = r.reactions.reduce((s, x) => s + x.ry, 0);
    close(ry, -total, 1e-9);
  });

  test(`${key}: every joint is in equilibrium`, () => {
    const { model } = make({ panels: 8, span: 32 });
    const r = solve(model);
    const sum = model.nodes.map(() => ({ x: 0, y: 0 }));
    model.members.forEach((m, i) => {
      const p = model.nodes[m.a], q = model.nodes[m.b];
      const L = Math.hypot(q.x - p.x, q.y - p.y);
      const c = (q.x - p.x) / L, s = (q.y - p.y) / L;
      // tension pulls node a towards b and b towards a
      sum[m.a].x += r.forces[i] * c; sum[m.a].y += r.forces[i] * s;
      sum[m.b].x -= r.forces[i] * c; sum[m.b].y -= r.forces[i] * s;
    });
    model.loads.forEach((l) => { sum[l.node].x += l.fx; sum[l.node].y += l.fy; });
    r.reactions.forEach((x) => { sum[x.node].x += x.rx; sum[x.node].y += x.ry; });
    sum.forEach((f) => { close(f.x, 0, 1e-7); close(f.y, 0, 1e-7); });
  });
}

test('Pratt top chord at midspan matches the method of sections (M/h)', () => {
  const P = 50;
  const { model, deck } = pratt({ span: 24, panels: 6, height: 4, panelLoad: P });
  const r = solve(model);
  // top nodes are numbered after the 7 deck nodes: top[i] = 7 + (i - 1)
  const top = (i) => deck.length + i - 1;
  // Section through panel 2-3, moments about deck node 3 (midspan): M = 18P
  const i = findMember(model, top(2), top(3));
  close(r.forces[i], -(18 * P) / 4, 1e-9);
  // bottom chord in the same panel, moments about top node 2: M = 16P
  const j = findMember(model, deck[2], deck[3]);
  close(r.forces[j], (16 * P) / 4, 1e-9);
});

test('Pratt diagonals are in tension and Howe diagonals in compression', () => {
  const p = pratt();
  const h = howe();
  const rp = solve(p.model), rh = solve(h.model);
  const isDiagonal = (model, m) => {
    const a = model.nodes[m.a], b = model.nodes[m.b];
    return a.x !== b.x && a.y !== b.y;
  };
  const inner = (model, m) => !model.supports.some((s) => s.node === m.a || s.node === m.b);
  p.model.members.forEach((m, i) => { if (isDiagonal(p.model, m) && inner(p.model, m)) assert.ok(rp.forces[i] > 0); });
  h.model.members.forEach((m, i) => { if (isDiagonal(h.model, m) && inner(h.model, m)) assert.ok(rh.forces[i] < 0); });
});

test('Warren truss carries load with no verticals', () => {
  const { model } = warren({ panels: 5 });
  const verticals = model.members.filter((m) => model.nodes[m.a].x === model.nodes[m.b].x);
  assert.equal(verticals.length, 0);
  assert.ok(solve(model).ok);
});

test('odd panel counts are rejected for trusses with verticals', () => {
  assert.throws(() => pratt({ panels: 5 }), /even number/);
});
