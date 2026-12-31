// Share links: the whole model travels in the URL hash as base64url JSON.

export function encodeModel(model, deck = []) {
  const round = (v) => Math.round(v * 1000) / 1000;
  const data = {
    v: 1,
    n: model.nodes.map((p) => [round(p.x), round(p.y)]),
    m: model.members.map((m) => [m.a, m.b]),
    s: model.supports.map((s) => [s.node, s.x ? 1 : 0, s.y ? 1 : 0]),
    l: model.loads.map((l) => [l.node, round(l.fx || 0), round(l.fy || 0)]),
    d: deck,
  };
  return toBase64Url(JSON.stringify(data));
}

export function decodeModel(hash) {
  if (!hash) return null;
  try {
    const d = JSON.parse(fromBase64Url(hash));
    if (d.v !== 1 || !Array.isArray(d.n)) return null;
    const model = {
      nodes: d.n.map(([x, y]) => ({ x: Number(x), y: Number(y) })),
      members: d.m.map(([a, b]) => ({ a: a | 0, b: b | 0 })),
      supports: d.s.map(([node, x, y]) => ({ node: node | 0, x: !!x, y: !!y })),
      loads: d.l.map(([node, fx, fy]) => ({ node: node | 0, fx: Number(fx), fy: Number(fy) })),
    };
    return { model, deck: Array.isArray(d.d) ? d.d.map((x) => x | 0) : [] };
  } catch {
    return null;
  }
}

function toBase64Url(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
