// A genetic algorithm that designs bridges.
//
// Search space ("ground structure"): the level's fixed road joints and
// anchors, plus one candidate joint above and one below every road joint
// and panel midpoint. The genome is
//   - one bit per candidate beam (is it built?)
//   - one height per candidate joint (where exactly is it?)
// Fitness (lower is better) is the cost of steel, plus steep penalties for
// a design that is a mechanism or that the truck overloads. Everything is
// evaluated with the same stiffness solver the player's bridge uses.
import { solve, determinacy } from './solver.js';
import { checkMembers } from './design.js';
import { axleLoads, vehicleLength } from './moving.js';
import { scaledTruck } from './crossing.js';
import { COST_PER_METRE } from './levels.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build the candidate joints and beams for a level model. */
export function groundStructure(base, deck, { maxUp = 6, maxDown = 6, above = true, below = false } = {}) {
  const xs = deck.map((n) => base.nodes[n].x);
  const panel = xs[1] - xs[0];
  const columns = [];
  for (let i = 0; i < xs.length; i++) {
    columns.push(xs[i]);
    if (i < xs.length - 1) columns.push((xs[i] + xs[i + 1]) / 2);
  }
  const joints = []; // { x, side: +1 above / -1 below, min, max }
  for (const x of columns) {
    if (above) joints.push({ x, side: 1, min: 0.8, max: maxUp });
    if (below) joints.push({ x, side: -1, min: 0.8, max: maxDown });
  }
  const fixedCount = base.nodes.length;
  // candidate beams: any pair (fixed or candidate) within reach, except road-road
  const pos = [
    ...base.nodes.map((n) => ({ x: n.x, y: n.y, fixed: true })),
    ...joints.map((j) => ({ x: j.x, y: j.side * (j.min + j.max) / 2, fixed: false, side: j.side })),
  ];
  const reach = panel * 1.05;
  const isRoad = (i) => i < fixedCount && deck.includes(i);
  const beams = [];
  for (let i = 0; i < pos.length; i++) {
    for (let k = i + 1; k < pos.length; k++) {
      if (isRoad(i) && isRoad(k)) continue;
      if (pos[i].fixed && pos[k].fixed && !isRoad(i) && !isRoad(k)) continue;
      // keep beams on one side of the road
      if (pos[i].side && pos[k].side && pos[i].side !== pos[k].side) continue;
      const dx = Math.abs(pos[i].x - pos[k].x);
      if (dx > reach + 1e-9) continue;
      if (dx < 1e-9 && pos[i].fixed && pos[k].fixed) continue;
      beams.push([i, k]);
    }
  }
  return { base, deck, joints, beams, fixedCount };
}

export function randomGenome(gs, rand, density = 0.4) {
  return {
    bits: gs.beams.map(() => rand() < density),
    heights: gs.joints.map((j) => j.min + rand() * (j.max - j.min)),
  };
}

/** Decode a genome to a solvable model, dropping unused candidate joints. */
export function decode(gs, g) {
  const { base, joints, beams, fixedCount } = gs;
  const used = new Set();
  beams.forEach(([a, b], i) => { if (g.bits[i]) { used.add(a); used.add(b); } });
  const nodes = base.nodes.map((n) => ({ ...n }));
  const map = new Map();
  for (let i = 0; i < fixedCount; i++) map.set(i, i);
  joints.forEach((j, k) => {
    const idx = fixedCount + k;
    if (!used.has(idx)) return;
    map.set(idx, nodes.length);
    nodes.push({ x: j.x, y: j.side * g.heights[k] });
  });
  const members = base.members.map((m) => ({ ...m }));
  beams.forEach(([a, b], i) => { if (g.bits[i]) members.push({ a: map.get(a), b: map.get(b) }); });
  return { ...base, nodes, members };
}

export function steelCost(model) {
  let metres = 0;
  for (const m of model.members) {
    if (m.road) continue;
    const a = model.nodes[m.a], b = model.nodes[m.b];
    metres += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return metres * COST_PER_METRE;
}

/** Truck positions used during evolution: front axle at each deck joint and beyond. */
export function probePositions(model, deck, vehicle) {
  const xs = deck.map((n) => model.nodes[n].x);
  const out = [];
  const L = vehicleLength(vehicle);
  for (const x of xs) out.push(x, x + L / 3, x + (2 * L) / 3);
  out.push(xs.at(-1) + L);
  return out;
}

export function evaluate(gs, g, truckFactor = 1) {
  const model = decode(gs, g);
  const cost = steelCost(model);
  const det = determinacy(model);
  if (det.degree < 0) return { fitness: 1e7 + 1e5 * -det.degree + cost, cost, ok: false, util: Infinity, model };
  const vehicle = scaledTruck(truckFactor);
  let util = 0;
  for (const x of probePositions(model, gs.deck, vehicle)) {
    const r = solve({ ...model, loads: axleLoads(model.nodes, gs.deck, x, vehicle) });
    if (!r.ok) return { fitness: 5e6 + cost, cost, ok: false, util: Infinity, model };
    for (const c of checkMembers(model, r)) if (c.util > util) util = c.util;
    if (util > 3) break; // already far past capacity: no need to probe further
  }
  const over = Math.max(0, util - 0.92); // margin for truck positions between probes
  const fitness = cost * (1 + 8 * over) + (over > 0 ? 2e4 * over + 5e3 : 0);
  return { fitness, cost, ok: over === 0, util, model };
}

export function createEvolution(gs, { seed = 1, population = 48, truckFactor = 1, elite = 3 } = {}) {
  const rand = mulberry32(seed);
  const pop = [];
  for (let i = 0; i < population; i++) {
    const g = randomGenome(gs, rand, i < population / 3 ? 0.75 : 0.3 + rand() * 0.3);
    pop.push({ g, ...evaluate(gs, g, truckFactor) });
  }
  pop.sort((a, b) => a.fitness - b.fitness);
  const history = [];
  let generation = 0;

  const tournament = () => {
    let best = pop[(rand() * pop.length) | 0];
    for (let i = 0; i < 2; i++) {
      const c = pop[(rand() * pop.length) | 0];
      if (c.fitness < best.fitness) best = c;
    }
    return best.g;
  };

  function child() {
    const p = tournament(), q = tournament();
    const bits = p.bits.map((b, i) => (rand() < 0.5 ? b : q.bits[i]));
    const heights = p.heights.map((h, i) => (rand() < 0.5 ? h : q.heights[i]));
    const rate = 1.5 / bits.length;
    for (let i = 0; i < bits.length; i++) if (rand() < rate) bits[i] = !bits[i];
    // pruning mutation: steel is the cost, so try removing a beam often
    if (rand() < 0.5) {
      const on = [];
      bits.forEach((b, i) => { if (b) on.push(i); });
      if (on.length) bits[on[(rand() * on.length) | 0]] = false;
    }
    gs.joints.forEach((j, i) => {
      if (rand() < 0.15) heights[i] = Math.min(j.max, Math.max(j.min, heights[i] + (rand() - 0.5) * 1.2));
    });
    return { bits, heights };
  }

  function step() {
    const next = pop.slice(0, elite);
    while (next.length < population) {
      const g = child();
      next.push({ g, ...evaluate(gs, g, truckFactor) });
    }
    next.sort((a, b) => a.fitness - b.fitness);
    pop.splice(0, pop.length, ...next);
    generation++;
    const best = pop[0];
    history.push({ generation, cost: best.cost, ok: best.ok, util: best.util, fitness: best.fitness });
    return best;
  }

  return {
    step,
    get best() { return pop[0]; },
    get generation() { return generation; },
    history,
  };
}
