// Challenge levels. Each level fixes the road joints and the anchor points;
// the player adds joints and beams, then sends a truck across.
// Beams cost money per metre; the road itself is free.

export const COST_PER_METRE = 100;

const road = (span, panels, y = 0) =>
  Array.from({ length: panels + 1 }, (_, i) => ({ x: (span / panels) * i, y }));

export const LEVELS = [
  {
    id: 'warmup',
    title: 'Warm-up',
    blurb: 'A short gap and a light van. Add a few beams above the road so it cannot sag.',
    nodes: road(12, 3),
    supports: [{ node: 0, x: true, y: true }, { node: 3, x: false, y: true }],
    truck: 0.5,
    budget: 4000,
  },
  {
    id: 'river',
    title: 'River crossing',
    blurb: 'Twenty metres of water and a full-size truck. Triangles are your friend.',
    nodes: road(20, 5),
    supports: [{ node: 0, x: true, y: true }, { node: 5, x: false, y: true }],
    truck: 1,
    budget: 7000,
  },
  {
    id: 'heavy',
    title: 'Heavy haul',
    blurb: 'Same idea, double the weight. Taller bridges spread the load better.',
    nodes: road(24, 6),
    supports: [{ node: 0, x: true, y: true }, { node: 6, x: false, y: true }],
    truck: 2,
    budget: 11000,
  },
  {
    id: 'pier',
    title: 'Middle pier',
    blurb: 'A long crossing with a pier in the middle. Use it.',
    nodes: road(36, 8),
    supports: [{ node: 0, x: true, y: true }, { node: 4, x: false, y: true }, { node: 8, x: false, y: true }],
    truck: 1,
    budget: 10000,
  },
  {
    id: 'gorge',
    title: 'Deep gorge',
    blurb: 'No supports at road level. Build down to the ledges on the cliff walls.',
    nodes: [...road(24, 6), { x: 0, y: -5 }, { x: 24, y: -5 }],
    supports: [{ node: 7, x: true, y: true }, { node: 8, x: true, y: true }],
    truck: 1,
    budget: 9000,
    ai: { above: false, below: true, maxDown: 4.8 },
  },
];

/** Turn a level into an editable model with the road beams already built. */
export function levelModel(level) {
  const roadCount = level.nodes.filter((n) => n.y === 0).length;
  const deck = Array.from({ length: roadCount }, (_, i) => i);
  const members = [];
  for (let i = 0; i < roadCount - 1; i++) members.push({ a: i, b: i + 1, road: true });
  return {
    model: {
      nodes: level.nodes.map((n) => ({ ...n, locked: true })),
      members,
      supports: level.supports.map((s) => ({ ...s })),
      loads: [],
    },
    deck,
  };
}

export function bridgeCost(model) {
  let metres = 0;
  for (const m of model.members) {
    if (m.road) continue;
    const a = model.nodes[m.a], b = model.nodes[m.b];
    metres += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return Math.round(metres * COST_PER_METRE);
}

export function stars(cost, budget, passed) {
  if (!passed) return 0;
  if (cost <= budget * 0.6) return 3;
  if (cost <= budget * 0.8) return 2;
  return cost <= budget ? 1 : 0;
}
