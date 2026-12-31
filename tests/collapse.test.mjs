import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressiveCollapse } from '../src/collapse.js';
import { checkMembers, firstFailure } from '../src/design.js';
import { solve } from '../src/solver.js';
import { pratt, warren } from '../src/presets.js';

test('a determinate truss collapses as soon as its first member fails', () => {
  const { model } = pratt();
  const c = progressiveCollapse(model);
  assert.equal(c.events.length, 1);
  assert.ok(c.mechanism);
  const first = firstFailure(checkMembers(model, solve(model)));
  assert.equal(c.events[0].member, first.member);
  assert.ok(Math.abs(c.collapseFactor - first.loadFactor) < 1e-9);
});

test('redundant members delay collapse and load factors never decrease', () => {
  const { model } = warren({ panels: 4 });
  // add three redundant members so the truss can redistribute force
  const redundant = { ...model, members: [...model.members, { a: 0, b: 6 }, { a: 4, b: 7 }, { a: 1, b: 7 }] };
  const c = progressiveCollapse(redundant);
  assert.ok(c.events.length >= 2);
  for (let i = 1; i < c.events.length; i++) assert.ok(c.events[i].loadFactor >= c.events[i - 1].loadFactor);
});
