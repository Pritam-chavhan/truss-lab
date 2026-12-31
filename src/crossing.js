// Simulate a vehicle crossing: step it along the deck, solve at every
// position and stop at the first member pushed past its capacity.
import { solve } from './solver.js';
import { checkMembers } from './design.js';
import { axleLoads, TRUCK, vehicleLength } from './moving.js';

export function scaledTruck(factor = 1) {
  return TRUCK.map((a) => ({ ...a, load: a.load * factor }));
}

export function simulateCrossing(model, deck, { factor = 1, step = 0.2 } = {}) {
  const vehicle = scaledTruck(factor);
  const xs = deck.map((n) => model.nodes[n].x);
  const start = xs[0], end = xs[xs.length - 1] + vehicleLength(vehicle);
  let peak = { util: 0, member: -1, x: start };
  for (let x = start; x <= end + 1e-9; x += step) {
    const r = solve({ ...model, loads: axleLoads(model.nodes, deck, x, vehicle) });
    if (!r.ok) return { passed: false, reason: 'mechanism', x, peak };
    checkMembers(model, r).forEach((c, i) => {
      if (c.util > peak.util) peak = { util: c.util, member: i, x, mode: c.mode };
    });
    if (peak.util > 1) return { passed: false, reason: 'overload', x, peak };
  }
  return { passed: true, peak };
}
