import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, levelModel } from '../src/levels.js';
import { groundStructure, createEvolution, decode, randomGenome, mulberry32, steelCost } from '../src/evolve.js';
import { simulateCrossing } from '../src/crossing.js';

const warmup = LEVELS[0];

test('the seeded random generator is reproducible', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('decode keeps only the candidate joints that some beam uses', () => {
  const { model, deck } = levelModel(warmup);
  const gs = groundStructure(model, deck);
  const g = randomGenome(gs, mulberry32(3), 0);
  const empty = decode(gs, g);
  assert.equal(empty.nodes.length, model.nodes.length);
  assert.equal(empty.members.length, model.members.length);
  g.bits[0] = true;
  assert.equal(decode(gs, g).members.length, model.members.length + 1);
});

test('the GA designs a bridge that really carries the truck, under budget', () => {
  const { model, deck } = levelModel(warmup);
  const gs = groundStructure(model, deck);
  const evo = createEvolution(gs, { seed: 11, truckFactor: warmup.truck });
  for (let i = 0; i < 60; i++) evo.step();
  const best = evo.best;
  assert.ok(best.ok);
  assert.ok(best.cost <= warmup.budget, `cost ${best.cost}`);
  // verify with the full step-by-step crossing, not the GA's probes
  assert.ok(simulateCrossing(best.model, deck, { factor: warmup.truck }).passed);
});

test('best fitness never gets worse from one generation to the next (elitism)', () => {
  const { model, deck } = levelModel(warmup);
  const evo = createEvolution(groundStructure(model, deck), { seed: 5, truckFactor: warmup.truck });
  for (let i = 0; i < 30; i++) evo.step();
  for (let i = 1; i < evo.history.length; i++) assert.ok(evo.history[i].fitness <= evo.history[i - 1].fitness + 1e-9);
});

test('steel cost ignores the free road beams', () => {
  const { model } = levelModel(warmup);
  assert.equal(steelCost(model), 0);
});
