// Name a member the way an engineer would on a drawing.
export function memberRole(nodes, m) {
  const a = nodes[m.a], b = nodes[m.b];
  const eps = 1e-6;
  if (Math.abs(a.x - b.x) < eps) return 'Vertical';
  if (Math.abs(a.y) < eps && Math.abs(b.y) < eps) return 'Bottom chord';
  if (Math.abs(a.y - b.y) < eps) return 'Top chord';
  if (Math.abs(a.y) > eps && Math.abs(b.y) > eps) return 'Top chord';
  return 'Diagonal';
}
