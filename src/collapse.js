// Progressive collapse: scale the applied loads up until a member reaches
// capacity, remove it, redistribute, and repeat until the structure turns
// into a mechanism. A linear-elastic, event-by-event approximation of how
// a real truss fails under overload.
import { solve } from './solver.js';
import { checkMembers } from './design.js';

export function progressiveCollapse(model, { maxEvents = 40 } = {}) {
  const events = [];
  const removed = new Set();
  let lambda = 0;

  for (let k = 0; k < maxEvents; k++) {
    const keep = model.members.map((_, i) => i).filter((i) => !removed.has(i));
    const sub = { ...model, members: keep.map((i) => model.members[i]) };
    const r = solve(sub);
    if (!r.ok) {
      return { events, removed: [...removed], collapseFactor: lambda, mechanism: r.reason === 'mechanism' };
    }
    const checks = checkMembers(sub, r);
    let worst = -1, util = 0;
    checks.forEach((c, i) => { if (c.util > util) { util = c.util; worst = i; } });
    if (worst < 0 || util === 0) return { events, removed: [...removed], collapseFactor: Infinity, mechanism: false };
    // load factor where this member reaches capacity; if the redistributed
    // force already exceeds it, it fails at once (a cascade).
    lambda = Math.max(lambda, 1 / util);
    const member = keep[worst];
    removed.add(member);
    events.push({ member, loadFactor: lambda, mode: checks[worst].mode, force: r.forces[worst] * lambda });
  }
  return { events, removed: [...removed], collapseFactor: lambda, mechanism: false };
}
