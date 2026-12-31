import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeModel, decodeModel } from '../src/share.js';
import { memberRole } from '../src/roles.js';
import { pratt } from '../src/presets.js';
import { solve } from '../src/solver.js';

test('a share link round-trips a bridge exactly', () => {
  const { model, deck } = pratt();
  const back = decodeModel(encodeModel(model, deck));
  assert.deepEqual(back.deck, deck);
  assert.equal(back.model.nodes.length, model.nodes.length);
  assert.deepEqual(back.model.members.map((m) => [m.a, m.b]), model.members.map((m) => [m.a, m.b]));
  // the decoded bridge solves to the same forces
  const a = solve(model), b = solve(back.model);
  a.forces.forEach((f, i) => assert.ok(Math.abs(f - b.forces[i]) < 1e-6));
});

test('share links are URL safe', () => {
  const { model, deck } = pratt({ panels: 10 });
  assert.match(encodeModel(model, deck), /^[A-Za-z0-9_-]+$/);
});

test('broken or foreign hashes are ignored, not thrown', () => {
  assert.equal(decodeModel(''), null);
  assert.equal(decodeModel('not-base64!!'), null);
  assert.equal(decodeModel(btoa(JSON.stringify({ v: 2, n: [] }))), null);
});

test('members are named the way an engineer would', () => {
  const nodes = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 8, y: 3 }];
  assert.equal(memberRole(nodes, { a: 0, b: 1 }), 'Bottom chord');
  assert.equal(memberRole(nodes, { a: 1, b: 2 }), 'Vertical');
  assert.equal(memberRole(nodes, { a: 2, b: 3 }), 'Top chord');
  assert.equal(memberRole(nodes, { a: 0, b: 2 }), 'Diagonal');
});
