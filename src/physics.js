// Verlet physics for the collapse animation. Surviving members become
// distance constraints, supports stay pinned, gravity does the rest.

export function createBody(nodes, members, supports) {
  const fixed = new Set(supports.filter((s) => s.x && s.y).map((s) => s.node));
  const rollers = new Set(supports.filter((s) => s.y && !s.x).map((s) => s.node));
  return {
    p: nodes.map((n) => ({ x: n.x, y: n.y })),
    prev: nodes.map((n) => ({ x: n.x, y: n.y })),
    links: members.map((m) => ({ a: m.a, b: m.b, rest: Math.hypot(nodes[m.b].x - nodes[m.a].x, nodes[m.b].y - nodes[m.a].y) })),
    fixed, rollers,
    restY: nodes.map((n) => n.y),
    groundY: Math.min(...nodes.map((n) => n.y)) - 6,
  };
}

export function step(body, dt = 1 / 60, gravity = -9.81, iterations = 12) {
  const { p, prev } = body;
  for (let i = 0; i < p.length; i++) {
    if (body.fixed.has(i)) continue;
    const vx = (p[i].x - prev[i].x) * 0.995;
    const vy = (p[i].y - prev[i].y) * 0.995;
    prev[i].x = p[i].x; prev[i].y = p[i].y;
    p[i].x += vx;
    p[i].y += vy + gravity * dt * dt;
  }
  for (let k = 0; k < iterations; k++) {
    for (const l of body.links) {
      const a = p[l.a], b = p[l.b];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-9;
      const diff = (d - l.rest) / d;
      const fa = body.fixed.has(l.a) ? 0 : body.fixed.has(l.b) ? 1 : 0.5;
      const fb = body.fixed.has(l.b) ? 0 : body.fixed.has(l.a) ? 1 : 0.5;
      a.x += dx * diff * fa; a.y += dy * diff * fa;
      b.x -= dx * diff * fb; b.y -= dy * diff * fb;
    }
    for (const i of body.rollers) p[i].y = body.restY[i]; // rollers slide, never drop
    for (let i = 0; i < p.length; i++) if (p[i].y < body.groundY) p[i].y = body.groundY;
  }
}
