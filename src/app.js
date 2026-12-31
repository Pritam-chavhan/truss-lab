import { solve } from './solver.js';
import { PRESETS } from './presets.js';
import { checkMembers, firstFailure } from './design.js';
import { axleLoads, vehicleLength } from './moving.js';
import { progressiveCollapse } from './collapse.js';
import { createBody, step as physicsStep } from './physics.js';
import { encodeModel, decodeModel } from './share.js';
import { memberRole } from './roles.js';
import { LEVELS, levelModel, bridgeCost, stars } from './levels.js';
import { scaledTruck } from './crossing.js';
import { SOLUTIONS } from './solutions.js';
import { groundStructure, createEvolution } from './evolve.js';
import { drawChart } from './chart.js';
import * as R from './render.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const MAX_GENERATIONS = 400;

const state = {
  mode: 'challenge',          // challenge | sandbox
  level: 0,
  preset: 'pratt',
  params: { span: 24, panels: 6, height: 4, panelLoad: 50 },
  player: null,               // { model, deck }
  showing: 'you',             // you | ai
  ai: null,                   // { evo, running, best, verified }
  result: null,
  checks: [],
  tool: 'move',
  view: null,
  drag: null,
  pending: null,
  hover: null,
  phase: 'static',            // static | truck | break | fallen
  truck: null,
  brk: null,
  fall: null,
  sparks: [],
  time: 0,
  undo: [],
};

function remember() {
  const p = state.player;
  state.undo.push(JSON.stringify({ model: p.model, deck: p.deck }));
  if (state.undo.length > 100) state.undo.shift();
}

function undo() {
  const last = state.undo.pop();
  if (!last) return;
  state.player = JSON.parse(last);
  state.showing = 'you';
  state.pending = null;
  afterModelChange();
}

const shown = () => (state.showing === 'ai' && state.ai?.best ? state.ai.best : state.player);
const model = () => shown().model;
const deck = () => shown().deck;
const truckFactor = () => (state.mode === 'challenge' ? LEVELS[state.level].truck : 1);
const editable = () => state.showing === 'you' && state.phase === 'static';

// ---------- setup ----------

function loadLevel(i) {
  state.mode = 'challenge';
  state.level = i;
  const { model: m, deck: d } = levelModel(LEVELS[i]);
  state.player = { model: m, deck: d };
  state.undo = [];
  resetAI();
  afterModelChange(true);
}

function loadPreset() {
  state.mode = 'sandbox';
  const { model: m, deck: d } = PRESETS[state.preset](state.params);
  state.player = { model: m, deck: d };
  resetAI();
  afterModelChange(true);
}

function afterModelChange(refit = false) {
  stopPhase();
  if (refit) state.view = null;
  analyse();
  updatePanel();
}

function resetAI() {
  state.ai = null;
  state.showing = 'you';
  $('evolve').textContent = 'Let the AI design';
  $('evolve').classList.remove('on');
  $('viewToggle').disabled = true;
  $('viewToggle').textContent = 'Show AI bridge';
  $('aiStats').innerHTML = 'Evolves beams and joint heights to find the cheapest bridge that still carries the truck.';
  drawChart($('chart'), [], budget());
}

const budget = () => (state.mode === 'challenge' ? LEVELS[state.level].budget : null);

// Loads used for the live colour preview: in challenges, the truck parked at midspan.
function previewLoads(m = model(), d = deck()) {
  if (state.mode === 'sandbox') return m.loads;
  const xs = d.map((n) => m.nodes[n].x);
  const vehicle = scaledTruck(truckFactor());
  const mid = (xs[0] + xs.at(-1)) / 2 + vehicleLength(vehicle) / 2;
  return axleLoads(m.nodes, d, mid, vehicle);
}

function analyse(loads, members = model().members) {
  const preview = loads === undefined;
  if (preview) loads = previewLoads();
  const m = { ...model(), loads, members };
  const r = solve(m);
  state.result = r;
  state.checks = r.ok ? checkMembers(m, r) : [];
  // the preview sets the bending scale; tests then show bending grow against it
  if (preview) state.refDisp = r.ok ? r.maxDisp : 0;
  return r;
}

function spanLength() {
  const d = deck(), n = model().nodes;
  if (d.length > 1) return Math.abs(n[d.at(-1)].x - n[d[0]].x);
  const xs = n.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs) || 10;
}

// ---------- geometry helpers ----------

function displayedPositions(factor) {
  const { nodes } = model();
  const r = state.result;
  if (!r || !r.ok || !factor) return nodes.map((n) => ({ x: n.x, y: n.y }));
  return nodes.map((n, i) => ({ x: n.x + r.displacements[i].ux * factor, y: n.y + r.displacements[i].uy * factor }));
}

function deflectionFactor() {
  // scale so the preview's largest movement shows as ~3.5% of the span
  const auto = state.refDisp > 1e-9 ? (spanLength() * 0.035) / state.refDisp : 0;
  const base = (Number($('scale').value) / 100) * auto;
  if (state.phase !== 'static' || !$('breathe').checked) return base;
  return base * (0.72 + 0.28 * Math.sin(state.time * 2.4));
}

function hitNode(sp, positions) {
  let best = -1, bestD = 16;
  positions.forEach((p, i) => {
    const s = R.toScreen(state.view, p);
    const d = Math.hypot(s.x - sp.x, s.y - sp.y);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function hitMember(sp, positions, members = model().members) {
  let best = -1, bestD = 10;
  members.forEach((m, i) => {
    const d = segDist(sp, R.toScreen(state.view, positions[m.a]), R.toScreen(state.view, positions[m.b]));
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const snap = (v, g = 0.5) => Math.round(v / g) * g;
const hasMember = (m, a, b) => m.members.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));

// ---------- editing ----------

function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!editable()) return;
  const sp = pointerPos(e);
  const m = model();
  const n = hitNode(sp, m.nodes);
  const k = n < 0 ? hitMember(sp, m.nodes) : -1;
  remember();

  switch (state.tool) {
    case 'move':
      if (n >= 0 && !m.nodes[n].locked) { state.drag = n; canvas.setPointerCapture(e.pointerId); }
      break;
    case 'node': {
      if (n >= 0) break;
      const w = R.toWorld(state.view, sp);
      m.nodes.push({ x: snap(w.x), y: snap(w.y) });
      break;
    }
    case 'member': {
      let target = n;
      if (target < 0) {
        // clicking empty space drops a new joint, so you can draw in one go
        const w = R.toWorld(state.view, sp);
        m.nodes.push({ x: snap(w.x), y: snap(w.y) });
        target = m.nodes.length - 1;
      }
      if (state.pending != null && state.pending !== target && !hasMember(m, state.pending, target)) {
        m.members.push({ a: state.pending, b: target });
      }
      state.pending = target;
      break;
    }
    case 'support': {
      if (n < 0) break;
      const i = m.supports.findIndex((s) => s.node === n);
      if (i < 0) m.supports.push({ node: n, x: true, y: true });
      else if (m.supports[i].x) m.supports[i] = { node: n, x: false, y: true };
      else m.supports.splice(i, 1);
      break;
    }
    case 'load': {
      if (n < 0) break;
      const cycle = [0, -50, -100, -200];
      const i = m.loads.findIndex((l) => l.node === n);
      const cur = i < 0 ? 0 : m.loads[i].fy;
      const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
      if (i >= 0) m.loads.splice(i, 1);
      if (next) m.loads.push({ node: n, fx: 0, fy: next });
      break;
    }
    case 'erase':
      if (n >= 0 && !m.nodes[n].locked) eraseNode(n);
      else if (k >= 0 && !m.members[k].road) m.members.splice(k, 1);
      break;
  }
  analyse();
  updatePanel();
});

canvas.addEventListener('pointermove', (e) => {
  const sp = pointerPos(e);
  if (state.drag != null) {
    const w = R.toWorld(state.view, sp);
    model().nodes[state.drag] = { x: snap(w.x, 0.25), y: snap(w.y, 0.25) };
    analyse();
    updatePanel();
  }
  updateHover(sp);
});
canvas.addEventListener('pointerup', () => { state.drag = null; });
canvas.addEventListener('pointerleave', () => { state.hover = null; $('tip').hidden = true; });

function eraseNode(n) {
  const m = model();
  m.nodes.splice(n, 1);
  const fix = (i) => (i > n ? i - 1 : i);
  m.members = m.members.filter((x) => x.a !== n && x.b !== n).map((x) => ({ ...x, a: fix(x.a), b: fix(x.b) }));
  m.supports = m.supports.filter((s) => s.node !== n).map((s) => ({ ...s, node: fix(s.node) }));
  m.loads = m.loads.filter((l) => l.node !== n).map((l) => ({ ...l, node: fix(l.node) }));
  shown().deck = deck().filter((d) => d !== n).map(fix);
  state.pending = null;
}

function updateHover(sp) {
  const tip = $('tip');
  const r = state.result;
  if (state.phase === 'fallen' || !r || !r.ok) { tip.hidden = true; state.hover = null; return; }
  const pos = displayedPositions(deflectionFactor());
  const members = state.phase === 'break' ? state.brk.members : model().members;
  const n = hitNode(sp, pos);
  const k = n < 0 ? hitMember(sp, pos, members) : -1;
  state.hover = n >= 0 ? { type: 'node', i: n } : k >= 0 ? { type: 'member', i: k } : null;
  if (!state.hover) { tip.hidden = true; return; }
  const eng = $('engineer').open;
  let html;
  if (n >= 0) {
    const d = r.displacements[n];
    html = `<b>Joint ${n + 1}${model().nodes[n].locked ? ' (fixed)' : ''}</b>Moves ${fmt(Math.hypot(d.ux, d.uy) * 1000, 1)} mm under load`;
  } else {
    const N = r.forces[k];
    const c = state.checks[k];
    const role = memberRole(model().nodes, members[k]);
    html = `<b>${members[k].road ? 'Road' : role}</b>${Math.abs(N) < 0.05 ? 'Carrying nothing' : (N > 0 ? 'Stretched' : 'Squeezed') + ` ${fmt(Math.abs(N), 0)} kN`}` +
      (c ? `<br>Working at ${fmt(c.util * 100, 0)}% of its strength` : '') +
      (eng && c ? `<br>σ = ${fmt(r.stresses[k] / 1000, 1)} MPa · ${c.mode}` : '');
  }
  tip.innerHTML = html;
  tip.hidden = false;
  const box = canvas.getBoundingClientRect();
  tip.style.left = Math.min(sp.x + 14, box.width - 220) + 'px';
  tip.style.top = Math.max(8, sp.y - 64) + 'px';
}

// ---------- test runs ----------

function stopPhase() {
  state.phase = 'static';
  state.truck = null;
  state.brk = null;
  state.fall = null;
  state.sparks = [];
  $('banner').hidden = true;
  $('truck').textContent = 'Send the truck';
  $('break').textContent = 'Break it';
}

function startTruck() {
  if (state.phase !== 'static') { stopPhase(); analyse(); updatePanel(); return; }
  const d = deck();
  if (d.length < 2) return banner('There is no road to drive on. Load a level or preset first.', true);
  const xs = d.map((i) => model().nodes[i].x);
  const vehicle = scaledTruck(truckFactor());
  state.phase = 'truck';
  state.truck = { x: xs[0] - 1, end: xs.at(-1) + vehicleLength(vehicle) + 2, vehicle, peak: 0, peakMember: -1 };
  $('truck').textContent = 'Stop';
  const tonnes = Math.round(vehicle.reduce((s, a) => s + a.load, 0) / 9.81);
  banner(`A ${tonnes}-tonne truck is crossing${state.showing === 'ai' ? ' the AI\'s bridge' : ''}…`);
}

function stepTruck(dt) {
  const t = state.truck;
  t.x += dt * 7;
  const live = axleLoads(model().nodes, deck(), t.x, t.vehicle);
  const r = analyse(mergeLoads(model().loads, live));
  if (!r.ok) return failCrossing(-1, 'mechanism');
  state.checks.forEach((c, i) => { if (c.util > t.peak) { t.peak = c.util; t.peakMember = i; } });
  if (t.peak > 1) return failCrossing(t.peakMember, state.checks[t.peakMember].mode);
  if (t.x > t.end) succeedCrossing(t.peak);
}

function succeedCrossing(peak) {
  const who = state.showing === 'ai' ? 'The AI\'s bridge' : 'Your bridge';
  stopPhase();
  analyse();
  if (state.mode === 'challenge') {
    const lv = LEVELS[state.level];
    const cost = bridgeCost(model());
    const s = stars(cost, lv.budget, true);
    if (state.showing === 'you') saveBest(lv.id, cost, s);
    const ai = state.ai?.verified ? ` The AI's best so far: <b>$${fmt(state.ai.best.cost, 0)}</b>.` : '';
    banner(cost <= lv.budget
      ? `${who} held! Cost <b>$${fmt(cost, 0)}</b> of $${fmt(lv.budget, 0)} · ${'★'.repeat(s)}${'☆'.repeat(3 - s)}.${ai}`
      : `${who} held, but it cost <b>$${fmt(cost, 0)}</b>, over the $${fmt(lv.budget, 0)} budget. Try fewer or shorter beams.`, cost > lv.budget);
    offerNextLevel(cost <= lv.budget && state.showing === 'you');
  } else {
    banner(`Safe crossing. The hardest-working beam reached <b>${fmt(peak * 100, 0)}%</b> of its strength.`);
  }
  renderLevels();
  updatePanel();
}

// After a win, a one-tap way on to the next level (or back to the start).
function offerNextLevel(won) {
  if (!won) return;
  const last = state.level === LEVELS.length - 1;
  const el = $('banner');
  el.insertAdjacentHTML('beforeend', `<div class="banner-actions"><button id="nextLevel" class="primary">${last ? 'Play again from level 1' : `Next: ${LEVELS[state.level + 1].title}`}</button></div>`);
  $('nextLevel').addEventListener('click', () => { loadLevel(last ? 0 : state.level + 1); renderLevels(); });
}

function failCrossing(member, mode) {
  const m = model();
  const pos = displayedPositions(deflectionFactor());
  const broken = new Set(state.checks.map((c, i) => (c.util > 1 ? i : -1)).filter((i) => i >= 0));
  for (const i of broken) {
    const a = pos[m.members[i].a], b = pos[m.members[i].b];
    burst(R.toScreen(state.view, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), state.checks[i].mode === 'tension' ? '#4ea8ff' : '#ff6b3d');
  }
  const survivors = m.members.filter((_, i) => !broken.has(i));
  const t = state.truck;
  state.phase = 'fallen';
  state.fall = {
    body: createBody(pos, survivors, m.supports),
    members: survivors,
    truck: { x: t.x, dy: 0, vy: 0, rot: 0, vrot: (Math.random() - 0.5) * 0.8, vehicle: t.vehicle, deckY: deckYFn(pos) },
  };
  $('truck').textContent = 'Try again';
  let msg;
  if (mode === 'mechanism' || member < 0) msg = 'It folded like a card table: some part can move freely. Add beams to make triangles.';
  else {
    const role = memberRole(m.nodes, m.members[member]).toLowerCase();
    const how = mode === 'tension' ? 'was stretched until it snapped' : mode === 'buckling' ? 'was squeezed until it buckled' : 'was crushed';
    msg = `Crash! A ${m.members[member].road ? 'road beam' : role} ${how}. Strengthen that area with another triangle or a taller shape.`;
  }
  banner(msg, true);
}

function deckYFn(pos) {
  const d = deck();
  return (x) => {
    let i = 0;
    while (i < d.length - 2 && x > pos[d[i + 1]].x) i++;
    const a = pos[d[i]], b = pos[d[i + 1]];
    const t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x || 1)));
    return a.y + (b.y - a.y) * t;
  };
}

function mergeLoads(a, b) {
  const map = new Map();
  for (const l of [...a, ...b]) {
    const cur = map.get(l.node) || { node: l.node, fx: 0, fy: 0 };
    cur.fx += l.fx || 0; cur.fy += l.fy || 0;
    map.set(l.node, cur);
  }
  return [...map.values()];
}

// "Break it": scale the load until things give, member by member.
function startBreak() {
  if (state.phase !== 'static') { stopPhase(); analyse(); updatePanel(); return; }
  const loads = previewLoads();
  const m = { ...model(), loads };
  const base = solve(m);
  if (!base.ok) return banner('It is already unstable. Add beams first.', true);
  if (!loads.length) return banner('Add some weight first, then break it.', true);
  const plan = progressiveCollapse(m);
  if (!plan.events.length) return banner('Nothing ever fails under this load.', true);
  state.phase = 'break';
  state.brk = { plan, loads, lambda: 0, next: 0, members: model().members.slice(), removed: [], hold: 0 };
  $('break').textContent = 'Stop';
  banner('Piling on weight until something gives…');
}

function stepBreak(dt) {
  const b = state.brk;
  if (b.hold > 0) { b.hold -= dt; return; }
  const ev = b.plan.events[b.next];
  if (ev) {
    const rate = Math.max(0.6, b.plan.events[0].loadFactor / 2.2);
    b.lambda = Math.min(ev.loadFactor, b.lambda + rate * dt);
    if (b.lambda >= ev.loadFactor - 1e-9) {
      const member = model().members[ev.member];
      const pos = displayedPositions(deflectionFactor());
      burst(R.toScreen(state.view, { x: (pos[member.a].x + pos[member.b].x) / 2, y: (pos[member.a].y + pos[member.b].y) / 2 }), ev.mode === 'tension' ? '#4ea8ff' : '#ff6b3d');
      b.removed.push(ev.member);
      b.members = model().members.filter((_, i) => !b.removed.includes(i));
      b.next++;
      b.hold = 0.45;
    }
  }
  const scaled = b.loads.map((l) => ({ ...l, fx: l.fx * b.lambda, fy: l.fy * b.lambda }));
  const r = analyse(scaled, b.members);
  if (!ev || !r.ok) {
    const pos = displayedPositions(0);
    state.phase = 'fallen';
    state.fall = { body: createBody(pos, b.members, model().supports), members: b.members };
    const first = b.plan.events[0];
    const how = first.mode === 'tension' ? 'snapped' : first.mode === 'buckling' ? 'buckled' : 'crushed';
    banner(`It took <b>${fmt(b.plan.collapseFactor, 2)}×</b> the normal load to bring it down. The first beam ${how}, and ${b.plan.events.length > 1 ? `${b.plan.events.length - 1} more followed` : 'the rest could not cope'}.`, true);
  }
}

function burst(p, color) {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 260;
    state.sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, life: 1, color: Math.random() < 0.3 ? '#fff3d6' : color });
  }
}

function banner(html, bad = false) {
  const el = $('banner');
  el.innerHTML = html;
  el.classList.toggle('bad', bad);
  el.hidden = false;
}

// ---------- AI ----------

function toggleEvolution() {
  if (state.ai?.running) { state.ai.running = false; finishEvolution(); return; }
  stopPhase();
  const lv = state.mode === 'challenge' ? LEVELS[state.level] : null;
  const base = levelBase();
  const gs = groundStructure(base.model, base.deck, lv?.ai || {});
  const evo = createEvolution(gs, { seed: (Math.random() * 1e9) | 0, truckFactor: truckFactor() });
  state.ai = { evo, running: true, best: null, verified: false, started: performance.now(), deck: base.deck };
  state.showing = 'ai';
  $('evolve').textContent = 'Stop the AI';
  $('evolve').classList.add('on');
  $('viewToggle').disabled = false;
  $('viewToggle').textContent = 'Show my bridge';
  state.view = null;
}

// The AI starts from the same blank road the player gets (or the preset's deck).
function levelBase() {
  if (state.mode === 'challenge') return levelModel(LEVELS[state.level]);
  const p = state.player;
  const d = p.deck;
  const nodes = d.map((i) => ({ ...p.model.nodes[i], locked: true }));
  const members = [];
  for (let i = 0; i < d.length - 1; i++) members.push({ a: i, b: i + 1, road: true });
  const remap = new Map(d.map((n, i) => [n, i]));
  const supports = p.model.supports.filter((s) => remap.has(s.node)).map((s) => ({ ...s, node: remap.get(s.node) }));
  return { model: { nodes, members, supports, loads: [] }, deck: d.map((_, i) => i) };
}

function stepEvolution() {
  const ai = state.ai;
  // one generation per frame, so you can watch the design improve
  if (ai.evo.generation < MAX_GENERATIONS) ai.evo.step();
  const best = ai.evo.best;
  ai.best = { model: best.model, deck: ai.deck, cost: best.cost, ok: best.ok, util: best.util };
  if (state.showing === 'ai' && state.phase === 'static') { analyse(); updatePanel(); }
  updateAIStats();
  if (ai.evo.generation >= MAX_GENERATIONS) { ai.running = false; finishEvolution(); }
}

function finishEvolution() {
  const ai = state.ai;
  ai.verified = !!ai.best?.ok;
  $('evolve').textContent = 'Evolve again';
  $('evolve').classList.remove('on');
  updateAIStats();
}

function updateAIStats() {
  const ai = state.ai;
  if (!ai) return;
  const h = ai.evo.history;
  drawChart($('chart'), h, budget());
  const b = ai.best;
  const secs = ((performance.now() - ai.started) / 1000).toFixed(1);
  const first = h.find((x) => x.ok);
  const start = first ? first.cost : 0;
  const saved = first && b?.ok ? Math.round((1 - b.cost / start) * 100) : 0;
  $('aiStats').innerHTML = `Generation <b>${ai.evo.generation}</b> · ${ai.evo.generation * 48} designs tried${ai.running ? ` · ${secs}s` : ''}<br>` +
    (b?.ok ? `Best bridge that holds: <b>$${fmt(b.cost, 0)}</b>${saved > 0 ? `, ${saved}% cheaper than its first working design` : ''}` : 'Still searching for a design that holds…') +
    (state.mode === 'challenge' && b?.ok ? `<br>Your bridge: <b>$${fmt(bridgeCost(state.player.model), 0)}</b>` : '');
}

// ---------- drawing ----------

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.view = null;
}

function viewNodes() {
  // fit to the level plus some headroom so there is space to build
  const m = state.player.model;
  const pts = m.nodes.slice();
  if (state.mode === 'challenge') {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    // leave room above the road to build, a little below it, and room on the
    // left so the truck is on screen as it drives onto the bridge
    pts.push({ x: Math.min(...xs) - 3, y: Math.max(...ys) + 5.5 }, { x: Math.max(...xs) + 1, y: Math.min(...ys) - 2.5 });
  }
  return pts.length ? pts : [{ x: 0, y: 0 }, { x: 10, y: 5 }];
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!state.view) state.view = R.fitView(viewNodes(), w, h);
  const v = state.view;
  ctx.clearRect(0, 0, w, h);
  R.drawGrid(ctx, v, w, h);

  const m = model();
  const r = state.result;
  const fallen = state.phase === 'fallen';
  const factor = deflectionFactor();
  const pos = fallen ? state.fall.body.p : displayedPositions(factor);
  const members = fallen ? state.fall.members : state.phase === 'break' ? state.brk.members : m.members;

  R.drawGround(ctx, v, m.supports, m.nodes, w, h);

  if (factor > 0 && r?.ok && !fallen) {
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(139,152,167,0.25)';
    ctx.lineWidth = 1;
    for (const x of members) line(m.nodes[x.a], m.nodes[x.b]);
    ctx.setLineDash([]);
  }

  const maxAbs = r?.ok ? Math.max(1e-6, ...r.forces.map(Math.abs)) : 1;
  members.forEach((x, i) => {
    let color = '#55657a', width = x.road ? 5 : 3;
    if (r?.ok && !fallen) {
      const N = r.forces[i];
      const util = state.checks[i]?.util ?? 0;
      // colour by how hard the beam works, so weak spots stand out
      color = R.forceColor(Math.sign(N) * Math.min(1, util * 1.1 + Math.abs(N) / maxAbs * 0.15));
      width = (x.road ? 4.5 : 2.5) + 4.5 * Math.min(1, util);
      if (util > 1) color = state.time % 0.3 < 0.15 ? '#ffffff' : '#ff3b2f';
    }
    if (fallen) color = x.road ? '#6b7a8b' : '#4c5967';
    if (state.hover?.type === 'member' && state.hover.i === i) width += 2.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    line(pos[x.a], pos[x.b]);
  });

  if (!fallen) for (const s of m.supports) R.drawSupport(ctx, R.toScreen(v, pos[s.node]), s);
  pos.forEach((p, i) => {
    const s = R.toScreen(v, p);
    const hot = (state.hover?.type === 'node' && state.hover.i === i) || state.pending === i || state.drag === i;
    ctx.fillStyle = hot ? '#f5a524' : m.nodes[i]?.locked ? '#9fb0c2' : '#e6edf3';
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, hot ? 6.5 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });

  if (!fallen && state.mode === 'sandbox') {
    const lambda = state.phase === 'break' ? state.brk.lambda : 1;
    const ref = Math.max(50, ...m.loads.map((l) => Math.abs(l.fy) * lambda));
    for (const l of m.loads) R.drawArrow(ctx, R.toScreen(v, pos[l.node]), l.fx * lambda, l.fy * lambda, '#f5a524', 54, ref);
  }

  if (state.phase === 'truck') R.drawTruck(ctx, v, state.truck.x, state.truck.vehicle, deckYFn(pos));
  if (fallen && state.fall.truck) {
    const t = state.fall.truck;
    R.drawTruck(ctx, v, t.x, t.vehicle, (x) => t.deckY(x) + t.dy, t.rot);
  }
  if (state.phase === 'static' && state.mode === 'challenge' && state.showing === 'you' && state.pending != null) {
    const p = R.toScreen(v, pos[state.pending]);
    ctx.strokeStyle = 'rgba(245,165,36,.5)';
    ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, Math.PI * 2); ctx.stroke();
  }

  R.drawSparks(ctx, state.sparks);
  const tag = $('viewtag');
  tag.hidden = state.showing !== 'ai';
  if (!tag.hidden && state.ai) tag.textContent = `AI design · generation ${state.ai.evo.generation}`;
}

function line(a, b) {
  const p = R.toScreen(state.view, a), q = R.toScreen(state.view, b);
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
}

// ---------- panel ----------

function updatePanel() {
  document.body.classList.toggle('challenge', state.mode === 'challenge');
  $('challengeBox').hidden = state.mode !== 'challenge';
  $('sandboxBox').hidden = state.mode !== 'sandbox';
  document.querySelectorAll('#modeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));

  if (state.mode === 'challenge') {
    const lv = LEVELS[state.level];
    const cost = bridgeCost(state.player.model);
    $('levelTitle').textContent = `${state.level + 1}. ${lv.title}`;
    $('levelBlurb').textContent = lv.blurb;
    $('cost').textContent = `$${fmt(cost, 0)}`;
    $('budget').textContent = `$${fmt(lv.budget, 0)}`;
    const bar = $('costBar');
    bar.style.width = `${Math.min(100, (cost / lv.budget) * 100)}%`;
    bar.style.background = cost > lv.budget ? 'var(--comp)' : cost > lv.budget * 0.8 ? 'var(--amber)' : 'var(--ok)';
  }

  const r = state.result;
  describeCanvas(r);
  const el = $('stats');
  const det = r?.determinacy;
  const detText = det ? `m ${det.m} + r ${det.r} ${det.degree === 0 ? '=' : det.degree > 0 ? '>' : '<'} 2j ${2 * det.j}` : '';
  if (!r || !r.ok) {
    el.innerHTML = `<div class="stat wide"><span>Status</span><strong class="c">${r?.reason === 'mechanism' ? 'Unstable: it would fold' : 'Invalid model'}</strong></div>
      <div class="stat wide"><span>${detText}</span>${(r?.errors || []).join('<br>')}</div>`;
    if (state.showing === 'ai') $('hint').textContent = 'The AI is still searching for a design that holds.';
    else if (state.phase === 'static') $('hint').textContent = state.mode === 'challenge' ? 'Not stable yet: it would fold under the truck. Add beams that form triangles.' : 'This shape is a mechanism. Add members or supports.';
    return;
  }
  if (state.phase === 'static' && state.showing === 'you') setHint();
  if (state.showing === 'ai') $('hint').textContent = 'You are looking at the AI\'s bridge. Send the truck over it, or press Show my bridge to keep building.';
  const maxT = Math.max(0, ...r.forces), maxC = Math.min(0, ...r.forces);
  const ff = firstFailure(state.checks);
  el.innerHTML = `
    <div class="stat"><span>Max tension</span><strong class="t">${fmt(maxT, 0)} kN</strong></div>
    <div class="stat"><span>Max compression</span><strong class="c">${fmt(-maxC, 0)} kN</strong></div>
    <div class="stat"><span>Max deflection</span><strong>${fmt(r.maxDisp * 1000, 1)} mm</strong></div>
    <div class="stat"><span>Safety factor</span><strong class="g">${Number.isFinite(ff.loadFactor) ? fmt(ff.loadFactor, 2) + '×' : '–'}</strong></div>
    <div class="stat wide"><span>Critical member</span><strong class="${ff.util > 1 ? 'c' : 'a'}">${ff.member >= 0 ? `${fmt(ff.util * 100, 0)}% · member ${ff.member + 1} (${state.checks[ff.member].mode})` : '–'}</strong></div>
    <div class="stat wide"><span>Determinacy · ${detText}</span><strong>${det.kind[0].toUpperCase() + det.kind.slice(1)}</strong></div>
    <div class="stat wide"><span>Method</span>Direct stiffness, steel E = 200 GPa, A = 50 cm², fy = 250 MPa, Euler buckling of a tube section</div>`;
}

// A text version of the drawing for screen readers.
function describeCanvas(r) {
  const m = model();
  const beams = m.members.filter((x) => !x.road).length;
  const who = state.showing === 'ai' ? "The AI's bridge" : 'Your bridge';
  let text = `${who}: ${beams} beam${beams === 1 ? '' : 's'}`;
  if (state.mode === 'challenge') text += `, costing $${fmt(bridgeCost(m), 0)} of a $${fmt(LEVELS[state.level].budget, 0)} budget`;
  if (!r || !r.ok) text += '. It is not stable yet and would fold.';
  else {
    const ff = firstFailure(state.checks);
    text += ff.member >= 0 ? `. With the truck in the middle, the hardest-working beam is at ${fmt(ff.util * 100, 0)}% of its strength.` : '.';
  }
  canvas.setAttribute('aria-label', text);
  $('summary').textContent = text;
}

function setHint() {
  const hints = {
    move: 'Drag any joint you added. The bridge re-solves as you move it.',
    node: 'Click empty space to add a joint.',
    member: 'Click joints (or empty space) to draw beams. Press Esc to lift the pen.',
    support: 'Click a joint: pin, then roller, then free.',
    load: 'Click a joint to cycle its weight: 50, 100, 200 kN, none.',
    erase: 'Click a joint or beam to delete it.',
  };
  $('hint').textContent = state.mode === 'challenge' && state.player.model.members.every((x) => x.road)
    ? 'Pick Beam and click from joint to joint to build above (or below) the road.'
    : hints[state.tool];
}

function renderLevels() {
  const box = $('levels');
  const best = JSON.parse(localStorage.getItem('truss-lab-best') || '{}');
  box.innerHTML = LEVELS.map((lv, i) => `<button data-level="${i}" class="${state.mode === 'challenge' && i === state.level ? 'on' : ''}" title="${lv.title}" aria-label="Level ${i + 1}: ${lv.title}${best[lv.id] ? ', ' + best[lv.id].stars + ' stars' : ''}"${state.mode === 'challenge' && i === state.level ? ' aria-current="true"' : ''}>${i + 1}<small>${'★'.repeat(best[lv.id]?.stars || 0)}</small></button>`).join('');
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { loadLevel(Number(b.dataset.level)); renderLevels(); }));
}

function saveBest(id, cost, s) {
  const best = JSON.parse(localStorage.getItem('truss-lab-best') || '{}');
  if (!best[id] || cost < best[id].cost) best[id] = { cost, stars: s };
  localStorage.setItem('truss-lab-best', JSON.stringify(best));
}

function syncOutputs() {
  $('spanOut').textContent = `${$('span').value} m`;
  $('panelsOut').textContent = $('panels').value;
  $('heightOut').textContent = `${$('height').value} m`;
  $('loadOut').textContent = `${$('load').value} kN`;
  $('scaleOut').textContent = `${$('scale').value}%`;
}

const fmt = (x, d) => Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- controls ----------

document.querySelectorAll('#modeTabs button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode === 'sandbox') loadPreset(); else loadLevel(state.level);
  renderLevels();
}));

document.querySelectorAll('#presets button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#presets button').forEach((x) => x.classList.toggle('on', x === b));
  state.preset = b.dataset.preset;
  loadPreset();
}));

for (const id of ['span', 'panels', 'height']) {
  $(id).addEventListener('input', () => { state.params[id] = Number($(id).value); syncOutputs(); loadPreset(); });
}
$('load').addEventListener('input', () => {
  state.params.panelLoad = Number($('load').value);
  const d = state.player.deck;
  const per = state.params.panelLoad;
  const m = state.player.model;
  m.loads = [...m.loads.filter((l) => !d.includes(l.node)), ...d.map((node, i) => ({ node, fx: 0, fy: -(i === 0 || i === d.length - 1 ? per / 2 : per) })).filter((l) => l.fy)];
  syncOutputs(); analyse(); updatePanel();
});
$('scale').addEventListener('input', syncOutputs);

function setTool(tool) {
  state.tool = tool;
  state.pending = null;
  document.querySelectorAll('#tools button').forEach((b) => { b.classList.toggle('on', b.dataset.tool === tool); b.setAttribute('aria-pressed', String(b.dataset.tool === tool)); });
  if (state.showing === 'ai') showYou();
  setHint();
}
document.querySelectorAll('#tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

function showYou() { state.showing = 'you'; $('viewToggle').textContent = 'Show AI bridge'; stopPhase(); analyse(); updatePanel(); }
function showAI() { state.showing = 'ai'; $('viewToggle').textContent = 'Show my bridge'; stopPhase(); analyse(); updatePanel(); }

$('undo').addEventListener('click', undo);
$('textbook').addEventListener('click', () => {
  if (state.mode !== 'challenge') return;
  remember();
  const lv = LEVELS[state.level];
  const base = levelModel(lv);
  state.player = { model: SOLUTIONS[lv.id](base.model), deck: base.deck };
  state.player.model.nodes.forEach((n, i) => { if (i < lv.nodes.length) n.locked = true; });
  showYou();
  banner(`Loaded a textbook design for $${fmt(bridgeCost(state.player.model), 0)}. Can you trim it, or let the AI beat it?`);
});
$('viewToggle').addEventListener('click', () => (state.showing === 'ai' ? showYou() : showAI()));
$('evolve').addEventListener('click', () => { toggleEvolution(); updatePanel(); });
$('truck').addEventListener('click', () => { startTruck(); updatePanel(); });
$('break').addEventListener('click', () => { startBreak(); updatePanel(); });
$('reset').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  if (state.mode === 'challenge') loadLevel(state.level); else loadPreset();
});
$('share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#${encodeModel(model(), deck())}`;
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); banner('Share link copied. Anyone who opens it gets this exact bridge.'); }
  catch { banner('The share link is in the address bar.'); }
});
$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ ...model(), deck: deck() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'bridge.json';
  a.click();
  URL.revokeObjectURL(a.href);
});

$('introBuild').addEventListener('click', () => { closeIntro(); setTool('member'); });
$('introAI').addEventListener('click', () => { closeIntro(); toggleEvolution(); updatePanel(); });
function closeIntro() { $('intro').hidden = true; localStorage.setItem('truss-lab-intro', '1'); }

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const tools = ['move', 'node', 'member', 'support', 'load', 'erase'];
  if (e.key >= '1' && e.key <= '6') setTool(tools[Number(e.key) - 1]);
  if (e.key === 't') { startTruck(); updatePanel(); }
  if (e.key === 'b') { startBreak(); updatePanel(); }
  if (e.key === 'a') { toggleEvolution(); updatePanel(); }
  if (e.key === 'Escape') state.pending = null;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
});
window.addEventListener('resize', resize);

// ---------- loop ----------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  if (state.ai?.running) stepEvolution();
  if (state.phase === 'truck') stepTruck(dt);
  else if (state.phase === 'break') stepBreak(dt);
  else if (state.phase === 'fallen') {
    for (let i = 0; i < 2; i++) physicsStep(state.fall.body, 1 / 60, -9.81 * 2.2);
    const t = state.fall.truck;
    if (t) { t.vy -= 9.81 * 2.2 * dt; t.dy += t.vy * dt; t.rot += t.vrot * dt; if (t.dy < -30) t.vy = 0; }
  }
  for (const p of state.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; p.life -= dt * 1.1; }
  state.sparks = state.sparks.filter((p) => p.life > 0);
  draw();
  requestAnimationFrame(frame);
}

// ---------- boot ----------

syncOutputs();
resize();
document.querySelectorAll('#tools button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === state.tool)));
const shared = decodeModel(location.hash.slice(1));
if (shared) { state.mode = 'sandbox'; state.player = shared; resetAI(); afterModelChange(true); }
else loadLevel(0);
renderLevels();
if (!localStorage.getItem('truss-lab-intro') && !shared) $('intro').hidden = false;
requestAnimationFrame(frame);
