// Works out who can go ahead together. No network, no Stellar types: amounts
// are BigInt, people are strings.

const CENT = 100_000n;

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
 *
 * With a `limit`, a larger group is cut down to it where that works. `extra` is
 * how many were left out only for that, and `tooMany` means it didn't work.
 */
export function findGroup(goal, pledges, limit = Infinity) {
  const all = largestGroup(goal, pledges);
  let best = all;
  // Too many for one transaction: leave out whoever adds least, unless somebody
  // else depends on them, until it fits or stops working.
  while (best.ready && best.group.length > limit) {
    const named = new Set(best.group.flatMap((p) => p.needs));
    const extra = best.group.find((p) => !named.has(p.who));
    if (!extra) break;
    best = largestGroup(goal, best.group.filter((p) => p !== extra));
  }
  if (best === all) return { ...all, extra: 0, tooMany: all.ready && all.group.length > limit };
  if (!best.ready || best.group.length > limit) return { ...all, extra: 0, tooMany: true };
  return { ...best, out: all.out, extra: all.group.length - best.group.length, tooMany: false };
}

function largestGroup(goal, pledges) {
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

/**
 * What would make a plan that doesn't fit yet go ahead. Two kinds of answer:
 *
 * - `join`: the fewest newcomers without conditions, and the least each of them
 *   has to offer. It looks for a way that keeps everyone in (`everyone`), and only
 *   if there is none, for one that works without somebody.
 * - `relax`: people who could make it work alone, by dropping their conditions.
 */
export function unlock(goal, pledges, limit) {
  const relax = pledges.filter((p) => (p.minPeople > 1 || p.needs.length)
    && findGroup(goal, pledges.map((x) => (x === p ? { ...p, minPeople: 1, needs: [] } : x)), limit).ready);
  let join = null;
  for (let people = 1; people <= limit; people++) {
    const way = newcomers(goal, pledges, people, limit);
    if (way?.everyone) return { join: way, relax };
    join ??= way;
  }
  return { join, relax };
}

/** Whether this many newcomers would do, and what each has to offer. */
function newcomers(goal, pledges, people, limit) {
  // Who ends up in depends on people's conditions, not on amounts. So offer plenty
  // first, see who is in, and then ask only for what they leave open.
  const extra = Array.from({ length: people }, (_, i) => ({ who: `newcomer ${i}`, cap: goal, minPeople: 1, needs: [] }));
  const { ready, group, tooMany } = findGroup(goal, [...pledges, ...extra], limit);
  if (!ready || tooMany) return null;
  const others = group.filter((p) => !extra.includes(p));
  const open = others.reduce((rest, p) => rest - p.cap, goal);
  const cents = open > 0n ? (open + BigInt(people) * CENT - 1n) / (BigInt(people) * CENT) : 1n;
  return { people, each: cents * CENT, everyone: others.length === pledges.length };
}
