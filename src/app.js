import { solve } from './solver.js';
import { PRESETS } from './presets.js';
import { checkMembers, firstFailure } from './design.js';
import { axleLoads, TRUCK, vehicleLength } from './moving.js';
import { progressiveCollapse } from './collapse.js';
import { createBody, step as physicsStep } from './physics.js';
import { encodeModel, decodeModel } from './share.js';
import { memberRole } from './roles.js';
import * as R from './render.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

const state = {
  preset: 'pratt',
  params: { span: 24, panels: 6, height: 4, panelLoad: 50 },
  model: null,
  deck: [],
  result: null,
  checks: [],
  tool: 'move',
  view: null,
  drag: null,
  pending: null,     // first node picked in member tool
  hover: null,
  mode: 'static',    // static | truck | break | fallen
  truck: null,
  brk: null,
  sparks: [],
  time: 0,
};

// ---------- model management ----------

function buildPreset() {
  const { model, deck } = PRESETS[state.preset](state.params);
  setModel(model, deck, true);
}

function setModel(model, deck, refit = false) {
  state.model = model;
  state.deck = deck;
  stopExperiments();
  if (refit) state.view = null;
  analyse();
}

function analyse(loads = state.model.loads, members = state.model.members) {
  const m = { ...state.model, loads, members };
  const r = solve(m);
  state.result = r;
  state.checks = r.ok ? checkMembers(m, r) : [];
  return r;
}

function setDeckLoads(perNode) {
  const deck = state.deck;
  const others = state.model.loads.filter((l) => !deck.includes(l.node));
  const deckLoads = deck.map((node, i) => ({ node, fx: 0, fy: -(i === 0 || i === deck.length - 1 ? perNode / 2 : perNode) }));
  state.model.loads = [...others, ...deckLoads.filter((l) => l.fy !== 0)];
}

// ---------- geometry helpers ----------

function displayedPositions(factor) {
  const { nodes } = state.model;
  const r = state.result;
  if (!r || !r.ok || !factor) return nodes.map((n) => ({ x: n.x, y: n.y }));
  return nodes.map((n, i) => ({ x: n.x + r.displacements[i].ux * factor, y: n.y + r.displacements[i].uy * factor }));
}

function deflectionFactor() {
  const base = Number($('scale').value);
  if (state.mode === 'break' || state.mode === 'fallen') return base;
  if (!$('breathe').checked || state.mode === 'truck') return base;
  return base * (0.72 + 0.28 * Math.sin(state.time * 2.4));
}

function hitNode(sp, positions) {
  let best = -1, bestD = 14;
  positions.forEach((p, i) => {
    const s = R.toScreen(state.view, p);
    const d = Math.hypot(s.x - sp.x, s.y - sp.y);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function hitMember(sp, positions, members = state.model.members) {
  let best = -1, bestD = 9;
  members.forEach((m, i) => {
    const a = R.toScreen(state.view, positions[m.a]);
    const b = R.toScreen(state.view, positions[m.b]);
    const d = segDist(sp, a, b);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const snap = (v, g = 0.25) => Math.round(v / g) * g;

// ---------- editing ----------

function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'static') return;
  const sp = pointerPos(e);
  const pos = state.model.nodes;
  const n = hitNode(sp, pos);
  const m = n < 0 ? hitMember(sp, pos) : -1;
  const model = state.model;

  switch (state.tool) {
    case 'move':
      if (n >= 0) { state.drag = n; canvas.setPointerCapture(e.pointerId); }
      break;
    case 'node': {
      if (n >= 0) break;
      const w = R.toWorld(state.view, sp);
      model.nodes.push({ x: snap(w.x), y: snap(w.y) });
      if (state.pending != null) model.members.push({ a: state.pending, b: model.nodes.length - 1 });
      break;
    }
    case 'member':
      if (n < 0) { state.pending = null; break; }
      if (state.pending == null) state.pending = n;
      else {
        if (n !== state.pending && !model.members.some((x) => (x.a === n && x.b === state.pending) || (x.b === n && x.a === state.pending))) {
          model.members.push({ a: state.pending, b: n });
        }
        state.pending = n; // chain members
      }
      break;
    case 'support': {
      if (n < 0) break;
      const i = model.supports.findIndex((s) => s.node === n);
      if (i < 0) model.supports.push({ node: n, x: true, y: true });
      else if (model.supports[i].x) model.supports[i] = { node: n, x: false, y: true };
      else model.supports.splice(i, 1);
      break;
    }
    case 'load': {
      if (n < 0) break;
      const cycle = [0, -50, -100, -200];
      const i = model.loads.findIndex((l) => l.node === n);
      const cur = i < 0 ? 0 : model.loads[i].fy;
      const idx = cycle.findIndex((c) => c === cur);
      const next = cycle[(idx + 1) % cycle.length];
      if (i >= 0) model.loads.splice(i, 1);
      if (next) model.loads.push({ node: n, fx: 0, fy: next });
      break;
    }
    case 'erase':
      if (n >= 0) eraseNode(n);
      else if (m >= 0) model.members.splice(m, 1);
      break;
  }
  analyse();
  updatePanel();
});

canvas.addEventListener('pointermove', (e) => {
  const sp = pointerPos(e);
  if (state.drag != null) {
    const w = R.toWorld(state.view, sp);
    state.model.nodes[state.drag] = { x: snap(w.x), y: snap(w.y) };
    analyse();
    updatePanel();
  }
  updateHover(sp);
});

canvas.addEventListener('pointerup', () => { state.drag = null; });
canvas.addEventListener('pointerleave', () => { state.hover = null; $('tip').hidden = true; });

function eraseNode(n) {
  const model = state.model;
  model.nodes.splice(n, 1);
  const fix = (i) => (i > n ? i - 1 : i);
  model.members = model.members.filter((m) => m.a !== n && m.b !== n).map((m) => ({ ...m, a: fix(m.a), b: fix(m.b) }));
  model.supports = model.supports.filter((s) => s.node !== n).map((s) => ({ ...s, node: fix(s.node) }));
  model.loads = model.loads.filter((l) => l.node !== n).map((l) => ({ ...l, node: fix(l.node) }));
  state.deck = state.deck.filter((d) => d !== n).map(fix);
  state.pending = null;
}

function updateHover(sp) {
  const tip = $('tip');
  const r = state.result;
  if (state.mode === 'fallen' || !r) { tip.hidden = true; return; }
  const pos = displayedPositions(deflectionFactor());
  const members = state.mode === 'break' ? state.brk.members : state.model.members;
  const n = hitNode(sp, pos);
  const m = n < 0 ? hitMember(sp, pos, members) : -1;
  state.hover = n >= 0 ? { type: 'node', i: n } : m >= 0 ? { type: 'member', i: m } : null;
  if (!state.hover || !r.ok) { tip.hidden = true; return; }
  let html;
  if (n >= 0) {
    const d = r.displacements[n];
    const rx = r.reactions.find((x) => x.node === n);
    html = `<b>Joint ${n + 1}</b>Deflection ${fmt(Math.hypot(d.ux, d.uy) * 1000, 1)} mm` +
      (rx ? `<br>Reaction ${fmt(rx.ry, 1)} kN up${Math.abs(rx.rx) > 0.05 ? `, ${fmt(rx.rx, 1)} kN across` : ''}` : '');
  } else {
    const N = r.forces[m];
    const c = state.checks[m];
    const role = memberRole(state.model.nodes, members[m]);
    html = `<b>${role} · member ${m + 1}</b>${N >= 0 ? 'Tension' : 'Compression'} ${fmt(Math.abs(N), 1)} kN` +
      `<br>Stress ${fmt(r.stresses[m] / 1000, 1)} MPa` +
      (c ? `<br>Utilization ${fmt(c.util * 100, 0)}% (${c.mode})` : '');
  }
  tip.innerHTML = html;
  tip.hidden = false;
  const box = canvas.getBoundingClientRect();
  tip.style.left = Math.min(sp.x + 14, box.width - 190) + 'px';
  tip.style.top = Math.max(8, sp.y - 64) + 'px';
}

// ---------- experiments ----------

function stopExperiments() {
  state.mode = 'static';
  state.truck = null;
  state.brk = null;
  state.sparks = [];
  $('banner').hidden = true;
  $('truck').textContent = 'Drive a truck';
  $('break').textContent = 'Break it';
}

function startTruck() {
  if (state.mode === 'truck') { stopExperiments(); analyse(); return; }
  stopExperiments();
  if (state.deck.length < 2) return banner('This bridge has no deck to drive on. Load a preset first.', true);
  const xs = state.deck.map((d) => state.model.nodes[d].x);
  state.mode = 'truck';
  state.truck = {
    x: xs[0] - 2, end: xs[xs.length - 1] + vehicleLength() + 2,
    peakUtil: 0, peakMember: -1, peakAt: 0,
    maxT: state.model.members.map(() => 0), maxC: state.model.members.map(() => 0),
  };
  $('truck').textContent = 'Stop truck';
  banner('A 300 kN truck is crossing. Watch the force wave move through the web.');
}

function stepTruck(dt) {
  const t = state.truck;
  t.x += dt * Math.max(4, (t.end - t.x) * 0 + 7);
  const live = axleLoads(state.model.nodes, state.deck, t.x, TRUCK);
  const loads = mergeLoads(state.model.loads, live);
  const r = analyse(loads);
  if (r.ok) {
    r.forces.forEach((N, i) => { if (N > t.maxT[i]) t.maxT[i] = N; if (N < t.maxC[i]) t.maxC[i] = N; });
    state.checks.forEach((c, i) => { if (c.util > t.peakUtil) { t.peakUtil = c.util; t.peakMember = i; t.peakAt = t.x; } });
  }
  if (t.x > t.end) {
    const role = t.peakMember >= 0 ? memberRole(state.model.nodes, state.model.members[t.peakMember]) : '';
    const util = t.peakUtil;
    stopExperiments();
    analyse();
    banner(util > 1
      ? `Overloaded: the ${role.toLowerCase()} (member ${t.peakMember + 1}) reached <b>${fmt(util * 100, 0)}%</b> of capacity. Try a deeper truss.`
      : `Safe crossing. Highest utilization <b>${fmt(util * 100, 0)}%</b> in the ${role.toLowerCase()} (member ${t.peakMember + 1}).`, util > 1);
  }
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

function startBreak() {
  if (state.mode === 'break' || state.mode === 'fallen') { stopExperiments(); analyse(); return; }
  stopExperiments();
  const base = analyse();
  if (!base.ok) return banner('Fix the structure first: it is already unstable.', true);
  if (!state.model.loads.length) return banner('Add some load first, then break it.', true);
  const plan = progressiveCollapse(state.model);
  if (!plan.events.length) return banner('Nothing ever fails under this load pattern.', true);
  state.mode = 'break';
  state.brk = { plan, lambda: 0, next: 0, members: state.model.members.slice(), removed: [], hold: 0 };
  $('break').textContent = 'Stop';
  banner('Scaling the load up until something gives…');
}

function stepBreak(dt) {
  const b = state.brk;
  if (b.hold > 0) { b.hold -= dt; return; }
  const ev = b.plan.events[b.next];
  if (ev) {
    const rate = Math.max(0.6, b.plan.events[0].loadFactor / 2.2);
    b.lambda = Math.min(ev.loadFactor, b.lambda + rate * dt);
    if (b.lambda >= ev.loadFactor - 1e-9) {
      // snap!
      const member = state.model.members[ev.member];
      const pos = displayedPositions(deflectionFactor());
      const mid = R.toScreen(state.view, { x: (pos[member.a].x + pos[member.b].x) / 2, y: (pos[member.a].y + pos[member.b].y) / 2 });
      burst(mid, ev.mode === 'tension' ? '#4ea8ff' : '#ff6b3d');
      b.removed.push(ev.member);
      b.members = state.model.members.filter((_, i) => !b.removed.includes(i));
      b.next++;
      b.hold = 0.45;
      if (b.next === 1) {
        const role = memberRole(state.model.nodes, member);
        const how = ev.mode === 'buckling' ? 'buckled' : ev.mode === 'yield' ? 'crushed' : 'snapped in tension';
        banner(`At <b>${fmt(ev.loadFactor, 2)}×</b> the design load the ${role.toLowerCase()} (member ${ev.member + 1}) ${how}.`, true);
      }
    }
  }
  const scaled = state.model.loads.map((l) => ({ ...l, fx: l.fx * b.lambda, fy: l.fy * b.lambda }));
  const r = analyse(scaled, b.members);
  if (!ev || !r.ok) {
    // mechanism: let gravity take over
    const pos = displayedPositions(0);
    state.mode = 'fallen';
    const sub = b.members;
    state.brk.body = createBody(pos, sub, state.model.supports);
    state.brk.fallTime = 0;
    const first = b.plan.events[0];
    banner(`Collapsed at <b>${fmt(b.plan.collapseFactor, 2)}×</b> the design load after ${b.plan.events.length} member failure${b.plan.events.length > 1 ? 's' : ''}. First to go: member ${first.member + 1} (${first.mode}). Press Reset to rebuild.`, true);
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

// ---------- drawing ----------

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.view = null;
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!state.view) state.view = R.fitView(state.model.nodes.length ? state.model.nodes : [{ x: 0, y: 0 }, { x: 10, y: 5 }], w, h);
  const v = state.view;
  ctx.clearRect(0, 0, w, h);
  R.drawGrid(ctx, v, w, h);

  const model = state.model;
  const r = state.result;
  const fallen = state.mode === 'fallen';
  const factor = deflectionFactor();
  const pos = fallen ? state.brk.body.p : displayedPositions(factor);
  const members = state.mode === 'break' || fallen ? state.brk.members : model.members;

  R.drawGround(ctx, v, model.supports, model.nodes, w, h);

  // ghost of the undeformed shape
  if (factor > 0 && r?.ok && !fallen) {
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(139,152,167,0.28)';
    ctx.lineWidth = 1;
    for (const m of members) line(model.nodes[m.a], model.nodes[m.b]);
    ctx.setLineDash([]);
  }

  // members
  const maxAbs = r?.ok ? Math.max(1e-6, ...r.forces.map(Math.abs)) : 1;
  members.forEach((m, i) => {
    let color = '#4a5869', width = 3;
    if (r?.ok && !fallen) {
      const N = r.forces[i];
      color = R.forceColor(N / maxAbs);
      width = 2.5 + 5 * Math.abs(N) / maxAbs;
      const util = state.checks[i]?.util ?? 0;
      if (util > 1) { color = state.time % 0.4 < 0.2 ? '#ffffff' : '#ff3b2f'; }
    }
    if (fallen) color = '#6b7a8b';
    if (state.hover?.type === 'member' && state.hover.i === i) width += 2.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    line(pos[m.a], pos[m.b]);
  });

  // supports, nodes
  if (!fallen) for (const s of model.supports) R.drawSupport(ctx, R.toScreen(v, pos[s.node]), s);
  pos.forEach((p, i) => {
    const s = R.toScreen(v, p);
    const hot = (state.hover?.type === 'node' && state.hover.i === i) || state.pending === i || state.drag === i;
    ctx.fillStyle = hot ? '#f5a524' : '#e6edf3';
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, hot ? 6.5 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });

  // loads and reactions
  if (!fallen) {
    const lambda = state.mode === 'break' ? state.brk.lambda : 1;
    const ref = Math.max(50, ...model.loads.map((l) => Math.abs(l.fy) * lambda));
    for (const l of model.loads) R.drawArrow(ctx, R.toScreen(v, pos[l.node]), l.fx * lambda, l.fy * lambda, '#f5a524', 54, ref);
    if (r?.ok && state.mode === 'static') {
      for (const x of r.reactions) {
        const p = R.toScreen(v, pos[x.node]);
        R.drawArrow(ctx, { x: p.x, y: p.y + 58 }, 0, x.ry, 'rgba(62,207,142,0.85)', 30, ref * 3);
      }
    }
  }

  if (state.mode === 'truck') {
    const deck = state.deck;
    const deckY = (x) => {
      let i = 0;
      while (i < deck.length - 2 && x > pos[deck[i + 1]].x) i++;
      const a = pos[deck[i]], b = pos[deck[i + 1]];
      const t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
      return a.y + (b.y - a.y) * t;
    };
    R.drawTruck(ctx, v, state.truck.x, TRUCK, deckY);
  }

  R.drawSparks(ctx, state.sparks);
}

function line(a, b) {
  const v = state.view;
  const p = R.toScreen(v, a), q = R.toScreen(v, b);
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
}

// ---------- panel ----------

function updatePanel() {
  const r = state.result;
  const el = $('stats');
  const det = r?.determinacy;
  const detText = det ? `m ${det.m} + r ${det.r} ${det.degree === 0 ? '=' : det.degree > 0 ? '>' : '<'} 2j ${2 * det.j}` : '';
  if (!r || !r.ok) {
    el.innerHTML = `<div class="stat wide"><span>Status</span><strong class="c">${r?.reason === 'mechanism' ? 'Unstable mechanism' : 'Invalid model'}</strong></div>
      <div class="stat wide"><span>${detText}</span>${(r?.errors || []).join('<br>')}</div>`;
    return;
  }
  const maxT = Math.max(0, ...r.forces), maxC = Math.min(0, ...r.forces);
  const ff = firstFailure(state.checks);
  const span = state.deck.length > 1 ? Math.abs(state.model.nodes[state.deck.at(-1)].x - state.model.nodes[state.deck[0]].x) : 0;
  const ratio = r.maxDisp > 0 && span ? Math.round(span / r.maxDisp) : null;
  el.innerHTML = `
    <div class="stat"><span>Max tension</span><strong class="t">${fmt(maxT, 0)} kN</strong></div>
    <div class="stat"><span>Max compression</span><strong class="c">${fmt(-maxC, 0)} kN</strong></div>
    <div class="stat"><span>Max deflection</span><strong>${fmt(r.maxDisp * 1000, 1)} mm</strong></div>
    <div class="stat"><span>Span / deflection</span><strong class="${ratio && ratio < 800 ? 'c' : 'g'}">${ratio ? 'L/' + ratio : '–'}</strong></div>
    <div class="stat wide"><span>Critical member</span><strong class="${ff.util > 1 ? 'c' : 'a'}">${ff.member >= 0 ? `${fmt(ff.util * 100, 0)}% · member ${ff.member + 1} (${state.checks[ff.member].mode})` : '–'}</strong></div>
    <div class="stat wide"><span>Determinacy · ${detText}</span><strong>${det.kind[0].toUpperCase() + det.kind.slice(1)}</strong></div>
    <div class="stat wide"><span>Safety factor before first failure</span><strong class="g">${Number.isFinite(ff.loadFactor) ? fmt(ff.loadFactor, 2) + '×' : '–'}</strong></div>`;
}

function syncOutputs() {
  $('spanOut').textContent = `${$('span').value} m`;
  $('panelsOut').textContent = $('panels').value;
  $('heightOut').textContent = `${$('height').value} m`;
  $('loadOut').textContent = `${$('load').value} kN`;
  $('scaleOut').textContent = `×${$('scale').value}`;
}

const fmt = (x, d) => Number(x).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- controls ----------

document.querySelectorAll('#presets button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#presets button').forEach((x) => x.classList.toggle('on', x === b));
  state.preset = b.dataset.preset;
  buildPreset(); updatePanel();
}));

for (const id of ['span', 'panels', 'height']) {
  $(id).addEventListener('input', () => {
    state.params[id] = Number($(id).value);
    syncOutputs(); buildPreset(); updatePanel();
  });
}
$('load').addEventListener('input', () => {
  state.params.panelLoad = Number($('load').value);
  setDeckLoads(state.params.panelLoad);
  syncOutputs(); analyse(); updatePanel();
});
$('scale').addEventListener('input', syncOutputs);

function setTool(tool) {
  state.tool = tool;
  state.pending = null;
  document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  const hints = {
    move: 'Drag any joint. The bridge re-solves as you move it.',
    node: 'Click empty space to add a joint (snaps to 0.25 m).',
    member: 'Click two joints to connect them. Keep clicking to chain members.',
    support: 'Click a joint: pin, then roller, then free.',
    load: 'Click a joint to cycle its load: 50, 100, 200 kN, none.',
    erase: 'Click a joint or member to delete it.',
  };
  $('hint').textContent = hints[tool];
}
document.querySelectorAll('#tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

$('truck').addEventListener('click', () => { startTruck(); updatePanel(); });
$('break').addEventListener('click', () => { startBreak(); updatePanel(); });
$('reset').addEventListener('click', () => { history.replaceState(null, '', location.pathname); buildPreset(); updatePanel(); });
$('share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#${encodeModel(state.model, state.deck)}`;
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); banner('Share link copied. Anyone who opens it sees this exact bridge.'); }
  catch { banner('Share link is now in the address bar.'); }
  setTimeout(() => { if (state.mode === 'static') $('banner').hidden = true; }, 2600);
});
$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ ...state.model, deck: state.deck }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'truss.json';
  a.click();
  URL.revokeObjectURL(a.href);
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const tools = ['move', 'node', 'member', 'support', 'load', 'erase'];
  if (e.key >= '1' && e.key <= '6') setTool(tools[Number(e.key) - 1]);
  if (e.key === 't') { startTruck(); updatePanel(); }
  if (e.key === 'b') { startBreak(); updatePanel(); }
  if (e.key === 'Escape') { state.pending = null; }
});

window.addEventListener('resize', resize);

// ---------- loop ----------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  if (state.mode === 'truck') stepTruck(dt);
  if (state.mode === 'break') stepBreak(dt);
  if (state.mode === 'fallen') {
    for (let i = 0; i < 2; i++) physicsStep(state.brk.body, 1 / 60, -9.81 * 2.2);
  }
  for (const p of state.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; p.life -= dt * 1.1; }
  state.sparks = state.sparks.filter((p) => p.life > 0);
  draw();
  requestAnimationFrame(frame);
}

// ---------- boot ----------

const shared = decodeModel(location.hash.slice(1));
syncOutputs();
resize();
if (shared) setModel(shared.model, shared.deck, true);
else buildPreset();
updatePanel();
requestAnimationFrame(frame);
