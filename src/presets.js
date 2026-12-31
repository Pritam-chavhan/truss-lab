// Parametric generators for classic bridge trusses.
// Every generator returns { name, model, deck } where `deck` lists the
// bottom-chord node indices from left to right (the loaded deck line).

const pin = (node) => ({ node, x: true, y: true });
const roller = (node) => ({ node, x: false, y: true });

function deckLoads(deck, perNode) {
  // Interior deck nodes take the full panel load, the end nodes half.
  return deck.map((node, i) => ({
    node, fx: 0, fy: -(i === 0 || i === deck.length - 1 ? perNode / 2 : perNode),
  }));
}

function verticalTruss(kind, { span = 24, panels = 6, height = 4, panelLoad = 50, curve = null } = {}) {
  if (panels < 2 || panels % 2) throw new Error('Use an even number of panels (2 or more).');
  const dx = span / panels;
  const nodes = [];
  const members = [];
  const deck = [];
  for (let i = 0; i <= panels; i++) { deck.push(nodes.length); nodes.push({ x: i * dx, y: 0 }); }
  const top = [];
  for (let i = 1; i < panels; i++) {
    const x = i * dx;
    const y = curve ? curve(x / span) * height : height;
    top[i] = nodes.length;
    nodes.push({ x, y });
  }
  const add = (a, b) => members.push({ a, b });
  for (let i = 0; i < panels; i++) add(deck[i], deck[i + 1]);
  for (let i = 1; i < panels - 1; i++) add(top[i], top[i + 1]);
  for (let i = 1; i < panels; i++) add(deck[i], top[i]);
  add(deck[0], top[1]);
  add(deck[panels], top[panels - 1]);
  const half = panels / 2;
  for (let i = 1; i < panels - 1; i++) {
    const leftHalf = i < half;
    const pratt = kind === 'pratt';
    // Pratt diagonals slope down towards midspan (tension under gravity),
    // Howe diagonals slope up towards midspan (compression under gravity).
    if (leftHalf === pratt) add(top[i], deck[i + 1]);
    else add(deck[i], top[i + 1]);
  }
  return {
    model: { nodes, members, supports: [pin(deck[0]), roller(deck[panels])], loads: deckLoads(deck, panelLoad) },
    deck,
  };
}

export function pratt(opts) { return { name: 'Pratt', ...verticalTruss('pratt', opts) }; }
export function howe(opts) { return { name: 'Howe', ...verticalTruss('howe', opts) }; }

export function bowstring(opts = {}) {
  const r = verticalTruss('pratt', { height: 5, ...opts, curve: (t) => 4 * t * (1 - t) });
  return { name: 'Bowstring', ...r };
}

export function warren({ span = 24, panels = 6, height = 4, panelLoad = 50 } = {}) {
  if (panels < 1) throw new Error('Use at least one panel.');
  const dx = span / panels;
  const nodes = [];
  const members = [];
  const deck = [];
  for (let i = 0; i <= panels; i++) { deck.push(nodes.length); nodes.push({ x: i * dx, y: 0 }); }
  const top = [];
  for (let i = 0; i < panels; i++) { top.push(nodes.length); nodes.push({ x: (i + 0.5) * dx, y: height }); }
  const add = (a, b) => members.push({ a, b });
  for (let i = 0; i < panels; i++) add(deck[i], deck[i + 1]);
  for (let i = 0; i < panels - 1; i++) add(top[i], top[i + 1]);
  for (let i = 0; i < panels; i++) { add(deck[i], top[i]); add(top[i], deck[i + 1]); }
  return {
    name: 'Warren',
    model: { nodes, members, supports: [pin(deck[0]), roller(deck[panels])], loads: deckLoads(deck, panelLoad) },
    deck,
  };
}

export const PRESETS = { pratt, howe, warren, bowstring };
