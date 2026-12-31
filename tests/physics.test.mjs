import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBody, step } from '../src/physics.js';

test('pinned nodes stay put and free nodes fall under gravity', () => {
  const body = createBody([{ x: 0, y: 0 }, { x: 5, y: 0 }], [], [{ node: 0, x: true, y: true }]);
  for (let i = 0; i < 30; i++) step(body);
  assert.deepEqual(body.p[0], { x: 0, y: 0 });
  assert.ok(body.p[1].y < -0.5);
});

test('a link keeps a pendulum at its rest length', () => {
  const body = createBody([{ x: 0, y: 0 }, { x: 3, y: 0 }], [{ a: 0, b: 1 }], [{ node: 0, x: true, y: true }]);
  for (let i = 0; i < 120; i++) step(body);
  const L = Math.hypot(body.p[1].x, body.p[1].y);
  assert.ok(Math.abs(L - 3) < 0.01, `length ${L}`);
});

test('rollers slide but do not drop', () => {
  const body = createBody([{ x: 0, y: 0 }, { x: 3, y: 0 }], [], [{ node: 1, x: false, y: true }]);
  for (let i = 0; i < 60; i++) step(body);
  assert.equal(body.p[1].y, 0);
});
