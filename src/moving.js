// Moving loads along the deck: a vehicle is a list of axles
// { offset, load } measured back from its front axle. Each axle load is
// split between the two deck nodes either side of it (lever rule), which
// is exactly how a stringer-and-floor-beam deck passes load to the truss.

export const TRUCK = Object.freeze([
  { offset: 0, load: 60 },
  { offset: 3.2, load: 120 },
  { offset: 4.4, load: 120 },
]);

export function axleLoads(nodes, deck, frontX, vehicle = TRUCK) {
  const loads = new Map();
  const xs = deck.map((n) => nodes[n].x);
  for (const axle of vehicle) {
    const x = frontX - axle.offset;
    if (x < xs[0] || x > xs[xs.length - 1]) continue; // off the bridge
    let i = 0;
    while (i < xs.length - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
    add(loads, deck[i], -axle.load * (1 - t));
    add(loads, deck[i + 1], -axle.load * t);
  }
  return [...loads].map(([node, fy]) => ({ node, fx: 0, fy }));
}

function add(map, node, fy) { if (fy === 0) return; map.set(node, (map.get(node) || 0) + fy); }

export function vehicleLength(vehicle = TRUCK) {
  return Math.max(...vehicle.map((a) => a.offset));
}

/**
 * Run a vehicle across the deck and record, for each member, the largest
 * tension and compression it ever sees: the force envelope a designer
 * would size the member for.
 */
export function envelope(model, deck, solve, { step = 0.25, vehicle = TRUCK } = {}) {
  const xs = deck.map((n) => model.nodes[n].x);
  const start = xs[0], end = xs[xs.length - 1] + vehicleLength(vehicle);
  const maxT = model.members.map(() => 0);
  const maxC = model.members.map(() => 0);
  for (let x = start; x <= end + 1e-9; x += step) {
    const r = solve({ ...model, loads: axleLoads(model.nodes, deck, x, vehicle) });
    if (!r.ok) return { ok: false };
    r.forces.forEach((N, i) => {
      if (N > maxT[i]) maxT[i] = N;
      if (N < maxC[i]) maxC[i] = N;
    });
  }
  return { ok: true, maxT, maxC };
}
