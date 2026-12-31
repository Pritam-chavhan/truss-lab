import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, levelModel, bridgeCost, stars } from '../src/levels.js';
import { SOLUTIONS } from '../src/solutions.js';
import { simulateCrossing } from '../src/crossing.js';

for (const level of LEVELS) {
  test(`${level.title}: the road alone cannot carry the truck`, () => {
    const { model, deck } = levelModel(level);
    assert.equal(simulateCrossing(model, deck, { factor: level.truck }).passed, false);
  });
  test(`${level.title}: the reference solution holds and fits the budget`, () => {
    const { model, deck } = levelModel(level);
    const sol = SOLUTIONS[level.id](model);
    assert.ok(simulateCrossing(sol, deck, { factor: level.truck }).passed);
    assert.ok(bridgeCost(sol) <= level.budget);
  });
}

test('stars reward cheaper bridges', () => {
  assert.equal(stars(5000, 10000, true), 3);
  assert.equal(stars(7500, 10000, true), 2);
  assert.equal(stars(9500, 10000, true), 1);
  assert.equal(stars(11000, 10000, true), 0);
  assert.equal(stars(1000, 10000, false), 0);
});
