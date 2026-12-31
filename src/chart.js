// Fitness curve: best feasible cost per generation, with the budget line.
export function drawChart(canvas, history, budget) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 288, h = canvas.clientHeight || 110;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const pad = { l: 44, r: 8, t: 10, b: 18 };
  ctx.font = '10px ui-sans-serif, system-ui';
  ctx.fillStyle = '#8b98a7';
  const pts = history.filter((p) => p.ok);
  if (!pts.length) {
    ctx.fillText(history.length ? 'Searching for a bridge that holds…' : 'Cost of the best design per generation', pad.l - 34, h / 2);
    return;
  }
  const maxG = Math.max(10, history.at(-1).generation);
  const costs = pts.map((p) => p.cost);
  let hi = Math.max(...costs, budget || 0), lo = Math.min(...costs);
  const span = Math.max(hi - lo, hi * 0.1);
  lo = Math.max(0, lo - span * 0.1); hi = hi + span * 0.05;
  const X = (g) => pad.l + ((g - 1) / Math.max(1, maxG - 1)) * (w - pad.l - pad.r);
  const Y = (c) => pad.t + (1 - (c - lo) / (hi - lo)) * (h - pad.t - pad.b);
  // axes labels
  ctx.textAlign = 'right';
  ctx.fillText(`$${Math.round(hi / 100) * 100}`, pad.l - 6, pad.t + 8);
  ctx.fillText(`$${Math.round(lo / 100) * 100}`, pad.l - 6, h - pad.b);
  ctx.textAlign = 'left';
  ctx.fillText('generation', pad.l, h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(String(maxG), w - pad.r, h - 4);
  if (budget) {
    ctx.strokeStyle = 'rgba(245,165,36,.7)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(pad.l, Y(budget)); ctx.lineTo(w - pad.r, Y(budget)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f5a524'; ctx.textAlign = 'left';
    ctx.fillText('budget', pad.l + 4, Y(budget) - 4);
  }
  const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
  grad.addColorStop(0, 'rgba(139,115,255,.35)');
  grad.addColorStop(1, 'rgba(139,115,255,0)');
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p.generation), Y(p.cost)) : ctx.moveTo(X(p.generation), Y(p.cost))));
  ctx.lineTo(X(pts.at(-1).generation), h - pad.b);
  ctx.lineTo(X(pts[0].generation), h - pad.b);
  ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p.generation), Y(p.cost)) : ctx.moveTo(X(p.generation), Y(p.cost))));
  ctx.strokeStyle = '#b9a8ff'; ctx.lineWidth = 2; ctx.stroke();
  const lp = pts.at(-1);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(X(lp.generation), Y(lp.cost), 3, 0, Math.PI * 2); ctx.fill();
}
