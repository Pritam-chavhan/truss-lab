// Reference solutions, one per level. They prove every level can be beaten
// under budget and double as examples ("Show me a solution").
const clone = (m) => ({ ...m, nodes: m.nodes.map((n) => ({ ...n })), members: m.members.map((x) => ({ ...x })) });

function warrenOver(model, from, to, height) {
  const out = clone(model);
  const tops = [];
  for (let i = from; i < to; i++) {
    const a = out.nodes[i], b = out.nodes[i + 1];
    tops.push(out.nodes.length);
    out.nodes.push({ x: (a.x + b.x) / 2, y: a.y + height });
  }
  tops.forEach((t, k) => {
    out.members.push({ a: from + k, b: t }, { a: t, b: from + k + 1 });
    if (k > 0) out.members.push({ a: tops[k - 1], b: t });
  });
  return out;
}

export const SOLUTIONS = {
  warmup: (m) => warrenOver(m, 0, 3, 2.5),
  river: (m) => warrenOver(m, 0, 5, 3),
  heavy: (m) => warrenOver(m, 0, 6, 4),
  pier: (m) => warrenOver(m, 0, 8, 3),
  gorge: (m) => {
    // an arch under the road, hung from the cliff ledges
    const out = clone(m);
    const arch = [];
    for (let i = 1; i < 6; i++) {
      const x = i * 4;
      arch.push(out.nodes.length);
      out.nodes.push({ x, y: -5 + 4 * (1 - ((x - 12) / 12) ** 2) });
    }
    const chain = [7, ...arch, 8];
    for (let k = 0; k < chain.length - 1; k++) out.members.push({ a: chain[k], b: chain[k + 1] });
    arch.forEach((n, k) => out.members.push({ a: k + 1, b: n }));
    out.members.push({ a: 0, b: 7 }, { a: 6, b: 8 }, { a: 1, b: 7 }, { a: 5, b: 8 });
    arch.forEach((n, k) => { if (k < 2) out.members.push({ a: n, b: k + 2 }); if (k > 2) out.members.push({ a: n, b: k }); });
    return out;
  },
};
