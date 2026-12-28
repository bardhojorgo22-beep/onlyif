// Works out who can go ahead together. No network, no Stellar types: amounts
// are BigInt, people are strings.

/**
 * An equal split where nobody pays more than their cap. `caps` run from
 * smallest to largest. Returns null if they don't reach the goal. This is the
 * same calculation as `split.rs`; the contract's answer is the one that counts.
 */
export function split(goal, caps) {
  let rest = goal;
  const shares = caps.map((cap, i) => {
    const even = rest / BigInt(caps.length - i);
    const share = cap < even ? cap : even;
    rest -= share;
    return share;
  });
  return rest === 0n ? shares : null;
}

const byCap = (a, b) => (a.cap < b.cap ? -1 : a.cap > b.cap ? 1 : a.who < b.who ? -1 : 1);

/**
 * Finds the largest group in which everyone's conditions hold.
 *
 * Start with everybody and keep removing people whose conditions fail. More
 * people never break a condition (the count, the friends and the money only
 * grow), so anyone removed could not have been in any smaller group either.
 * That is why there is exactly one largest group, whatever the order.
 *
 * Returns the group sorted by cap with each share, what is still missing, and
 * for everyone left out the reason and how many were still in at that point.
 */
export function findGroup(goal, pledges) {
  let group = [...pledges].sort(byCap);
  const out = [];
  for (;;) {
    const names = new Set(group.map((p) => p.who));
    const keep = [];
    for (const p of group) {
      const missing = p.needs.filter((n) => !names.has(n));
      if (missing.length) out.push({ pledge: p, why: 'needs', missing, size: group.length });
      else if (p.minPeople > group.length) out.push({ pledge: p, why: 'people', missing: p.minPeople - group.length, size: group.length });
      else keep.push(p);
    }
    if (keep.length === group.length) break;
    group = keep;
  }
  const total = group.reduce((sum, p) => sum + p.cap, 0n);
  const shares = group.length ? split(goal, group.map((p) => p.cap)) : null;
  return { ready: shares !== null, group, shares, short: total < goal ? goal - total : 0n, out };
}
