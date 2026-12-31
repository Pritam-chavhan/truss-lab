// Canvas rendering: blueprint grid, force-coloured members, supports,
// loads, reactions, the truck and collapse debris.

const TENS = [78, 168, 255];
const COMP = [255, 107, 61];
const MID = [58, 69, 82];
const AMBER = '#f5a524';

export function forceColor(t) {
  // t in [-1, 1]: -1 full compression, +1 full tension
  const k = Math.min(1, Math.abs(t));
  const end = t < 0 ? COMP : TENS;
  const c = MID.map((m, i) => Math.round(m + (end[i] - m) * Math.pow(k, 0.7)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function fitView(nodes, width, height, pad = Math.min(70, width * 0.06)) {
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(maxX - minX, 1), h = Math.max(maxY - minY, 1);
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2.6) / h, 120);
  return {
    scale,
    ox: width / 2 - ((minX + maxX) / 2) * scale,
    oy: height * 0.52 + ((minY + maxY) / 2) * scale,
  };
}

export const toScreen = (v, p) => ({ x: v.ox + p.x * v.scale, y: v.oy - p.y * v.scale });
export const toWorld = (v, s) => ({ x: (s.x - v.ox) / v.scale, y: (v.oy - s.y) / v.scale });

export function drawGrid(ctx, v, w, h) {
  const a = toWorld(v, { x: 0, y: h }), b = toWorld(v, { x: w, y: 0 });
  const step = v.scale > 30 ? 1 : 2;
  ctx.lineWidth = 1;
  for (let x = Math.floor(a.x / step) * step; x <= b.x; x += step) {
    const sx = Math.round(v.ox + x * v.scale) + 0.5;
    ctx.strokeStyle = x % 10 === 0 ? 'rgba(78,168,255,0.10)' : x % 5 === 0 ? 'rgba(78,168,255,0.06)' : 'rgba(78,168,255,0.03)';
    ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
  }
  for (let y = Math.floor(a.y / step) * step; y <= b.y; y += step) {
    const sy = Math.round(v.oy - y * v.scale) + 0.5;
    ctx.strokeStyle = y === 0 ? 'rgba(78,168,255,0.12)' : y % 5 === 0 ? 'rgba(78,168,255,0.06)' : 'rgba(78,168,255,0.03)';
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(w, sy); ctx.stroke();
  }
}

export function drawGround(ctx, v, supports, positions, w, h) {
  // abutments under the supports and a river below the deck
  if (!supports.length) return;
  const ys = supports.map((s) => toScreen(v, positions[s.node]).y);
  const baseY = Math.max(...ys) + 26;
  const water = ctx.createLinearGradient(0, baseY + 40, 0, h);
  water.addColorStop(0, 'rgba(30,70,110,0.25)');
  water.addColorStop(1, 'rgba(30,70,110,0.02)');
  ctx.fillStyle = water;
  ctx.fillRect(0, baseY + 50, w, h - baseY - 50);
  for (const s of supports) {
    const p = toScreen(v, positions[s.node]);
    ctx.fillStyle = '#16202b';
    ctx.strokeStyle = '#263443';
    ctx.beginPath();
    ctx.rect(p.x - 34, p.y + 24, 68, h);
    ctx.fill(); ctx.stroke();
  }
}

export function drawSupport(ctx, p, s) {
  ctx.strokeStyle = '#9fb0c2';
  ctx.fillStyle = '#1a2430';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y + 4);
  ctx.lineTo(p.x - 12, p.y + 20);
  ctx.lineTo(p.x + 12, p.y + 20);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  if (!s.x) {
    for (const dx of [-7, 0, 7]) {
      ctx.beginPath(); ctx.arc(p.x + dx, p.y + 23.5, 3, 0, Math.PI * 2); ctx.stroke();
    }
  } else {
    ctx.beginPath();
    for (let i = -14; i <= 10; i += 6) { ctx.moveTo(p.x + i, p.y + 26); ctx.lineTo(p.x + i + 5, p.y + 21); }
    ctx.stroke();
  }
}

export function drawArrow(ctx, p, fx, fy, color, maxLen = 60, ref = 100) {
  const mag = Math.hypot(fx, fy);
  if (mag < 1e-6) return;
  const len = Math.max(18, Math.min(maxLen, (mag / ref) * maxLen));
  const ux = fx / mag, uy = -fy / mag; // screen y points down
  const tail = { x: p.x - ux * (len + 8), y: p.y - uy * (len + 8) };
  const head = { x: p.x - ux * 8, y: p.y - uy * 8 };
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(head.x, head.y); ctx.stroke();
  const a = Math.atan2(uy, ux);
  ctx.beginPath();
  ctx.moveTo(head.x, head.y);
  ctx.lineTo(head.x - 9 * Math.cos(a - 0.4), head.y - 9 * Math.sin(a - 0.4));
  ctx.lineTo(head.x - 9 * Math.cos(a + 0.4), head.y - 9 * Math.sin(a + 0.4));
  ctx.closePath(); ctx.fill();
  return tail;
}

export function drawTruck(ctx, v, frontX, axles, deckY, extraRot = 0) {
  // body drawn in world units so it scales with the bridge
  const back = frontX - Math.max(...axles.map((a) => a.offset)) - 1.2;
  const front = frontX + 1.0;
  const yAt = (x) => deckY(x);
  const pf = toScreen(v, { x: front, y: yAt(front) });
  const pb = toScreen(v, { x: back, y: yAt(back) });
  const ang = Math.atan2(pf.y - pb.y, pf.x - pb.x);
  const len = Math.hypot(pf.x - pb.x, pf.y - pb.y);
  const s = v.scale;
  ctx.save();
  ctx.translate(pb.x, pb.y);
  ctx.rotate(ang + extraRot);
  const wheel = Math.max(3, 0.32 * s);
  const bodyH = 1.7 * s, cabL = 1.5 * s;
  ctx.fillStyle = '#e8eef5';
  ctx.strokeStyle = '#0b0f14';
  ctx.lineWidth = 1.5;
  // trailer
  roundRect(ctx, 0, -wheel * 2 - bodyH, len - cabL - 0.15 * s, bodyH, 3);
  ctx.fillStyle = AMBER; ctx.fill(); ctx.stroke();
  // cab
  ctx.fillStyle = '#e8eef5';
  roundRect(ctx, len - cabL, -wheel * 2 - bodyH * 0.78, cabL, bodyH * 0.78, 4);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#1d2a38';
  roundRect(ctx, len - cabL * 0.55, -wheel * 2 - bodyH * 0.7, cabL * 0.45, bodyH * 0.3, 2);
  ctx.fill();
  ctx.fillStyle = '#0b0f14';
  for (const a of axles) {
    const x = len - (1.0 * s) - a.offset * s;
    ctx.beginPath(); ctx.arc(x, -wheel, wheel, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b6b7c';
    ctx.beginPath(); ctx.arc(x, -wheel, wheel * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0f14';
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawSparks(ctx, sparks) {
  for (const p of sparks) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
}
