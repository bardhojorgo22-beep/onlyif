import test from 'node:test';
import assert from 'node:assert/strict';
import { costsMore, findGroup, split, unlock } from '../src/group.js';

const p = (who, cap, minPeople = 1, needs = []) => ({ who, cap: BigInt(cap), minPeople, needs });
const names = (r) => r.group.map((x) => x.who).sort().join('');

test('an equal split, except for people at their cap', () => {
  assert.deepEqual(split(300n, [100n, 100n, 100n]), [100n, 100n, 100n]);
  assert.deepEqual(split(300n, [40n, 150n, 200n]), [40n, 130n, 130n]);
  assert.deepEqual(split(10n, [9n, 9n, 9n]), [3n, 3n, 4n]);
  assert.equal(split(300n, [100n, 199n]), null);
});

test('one missing person can bring the whole group down, and bring it back', () => {
  const five = [p('A', 250, 5), p('B', 200, 1, ['A']), p('C', 150, 6), p('D', 100), p('E', 200, 1, ['C', 'B'])];
  const without = findGroup(900n, five);
  assert.equal(without.ready, false);
  assert.equal(names(without), 'D');
  assert.deepEqual(without.out.map((o) => o.pledge.who).join(''), 'CEAB');
  const together = findGroup(900n, [...five, p('F', 200)]);
  assert.equal(together.ready, true);
  assert.equal(names(together), 'ABCDEF');
  assert.deepEqual(together.shares, [100n, 150n, 162n, 162n, 163n, 163n]);
});

test('says how much money is still missing', () => {
  const r = findGroup(900n, [p('A', 100), p('B', 300)]);
  assert.deepEqual([r.ready, r.short], [false, 500n]);
  assert.equal(findGroup(900n, []).ready, false);
});

test('always finds the largest group: checked against every possible group', () => {
  let seed = 7;
  const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  let ready = 0;
  for (let round = 0; round < 3000; round++) {
    const who = [...'ABCDEF'].slice(0, 2 + rand(5));
    const all = who.map((w) => p(w, 1 + rand(30), 1 + rand(who.length + 1), who.filter((x) => x !== w && rand(6) === 0)));
    const goal = BigInt(5 + rand(60));
    let best = [];
    for (let mask = 1; mask < 1 << all.length; mask++) {
      const g = all.filter((_, i) => mask & (1 << i));
      const has = new Set(g.map((x) => x.who));
      const fine = g.every((x) => x.minPeople <= g.length && x.needs.every((n) => has.has(n)))
        && g.reduce((s, x) => s + x.cap, 0n) >= goal;
      if (fine && g.length > best.length) best = g;
    }
    const got = findGroup(goal, all);
    assert.equal(got.ready, best.length > 0);
    if (!got.ready) continue;
    ready++;
    assert.equal(names(got), best.map((x) => x.who).sort().join(''));
    assert.equal(got.shares.reduce((a, b) => a + b), goal);
    got.shares.forEach((s, i) => assert.ok(s <= got.group[i].cap));
  }
  assert.ok(ready > 300, `only ${ready} random cases could settle`);
});

test('a group too large for one transaction is cut down to one that works', () => {
  const crowd = Array.from({ length: 31 }, (_, i) => p(`P${String(i).padStart(2, '0')}`, 100 + i));
  const r = findGroup(900n, crowd, 30);
  assert.deepEqual([r.ready, r.group.length, r.extra, r.tooMany], [true, 30, 1, false]);
  assert.ok(!r.group.some((x) => x.who === 'P00'), 'the lowest limit goes first');

  // P00 stays if somebody depends on them.
  const friend = findGroup(900n, [...crowd, p('Z', 500, 1, ['P00'])], 30);
  assert.ok(friend.ready && friend.group.length === 30 && friend.group.some((x) => x.who === 'P00'));

  // Someone who wants 31 people can't have them, but must not block the others.
  const picky = findGroup(900n, [...crowd, p('Q', 50, 31)], 30);
  assert.ok(picky.ready && picky.group.length === 30 && !picky.group.some((x) => x.who === 'Q'));

  // If the goal needs everybody, it can't be done, and it says so.
  const all = findGroup(BigInt(crowd.reduce((s, x) => s + Number(x.cap), 0)), crowd, 30);
  assert.deepEqual([all.group.length, all.tooMany], [31, true]);
  assert.equal(findGroup(900n, crowd.slice(1), 30).extra, 0);
});

test('says what would make it work, and the answer is always right', () => {
  const E = 10_000_000n; // one euro
  const e = (who, cap, min, needs) => p(who, BigInt(cap) * E, min, needs);
  const five = [e('Ana', 250, 5), e('Ben', 200, 1, ['Ana']), e('Cleo', 150, 6), e('Dan', 100), e('Eva', 200, 1, ['Cleo'])];
  const demo = unlock(1000n * E, five, 30);
  assert.deepEqual(demo.join, { people: 1, each: 100n * E, everyone: true });
  assert.deepEqual(unlock(900n * E, five, 30).relax.map((x) => x.who), ['Cleo']);
  assert.equal(unlock(900n * E, [e('Ana', 900, 1, ['Zoe'])], 30).relax[0].who, 'Ana');

  // Joani wants three people. One rich newcomer would do, but then Joani isn't in.
  assert.deepEqual(unlock(30n * E, [e('Joani', 15, 3)], 30).join, { people: 2, each: 75n * E / 10n, everyone: true });
  // Nobody can bring back Zoe, so this only works without Ana.
  assert.deepEqual(unlock(30n * E, [e('Ana', 15, 1, ['Zoe'])], 30).join, { people: 1, each: 30n * E, everyone: false });

  let seed = 11;
  const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  let checked = 0;
  for (let round = 0; round < 1500; round++) {
    const who = [...'ABCDE'].slice(0, 1 + rand(5));
    const all = who.map((w) => e(w, 1 + rand(30), 1 + rand(8), who.filter((x) => x !== w && rand(6) === 0)));
    const goal = BigInt(5 + rand(90)) * E;
    if (findGroup(goal, all, 30).ready) continue;
    const { join, relax } = unlock(goal, all, 30);
    const withNew = (people, each) => {
      const r = findGroup(goal, [...all, ...Array.from({ length: people }, (_, i) => p(`n${i}`, each))], 30);
      return r.ready && (!join.everyone || r.group.length === all.length + people);
    };
    assert.ok(withNew(join.people, join.each), 'the suggestion works');
    if (join.each > 100_000n) assert.ok(!withNew(join.people, join.each - 100_000n), 'a cent less doesn’t');
    if (join.people > 1) assert.ok(!withNew(join.people - 1, goal), 'nor does one person fewer');
    for (const x of all) {
      const without = findGroup(goal, all.map((y) => (y === x ? { ...x, minPeople: 1, needs: [] } : y)), 30).ready;
      assert.equal(relax.includes(x), without);
    }
    checked++;
  }
  assert.ok(checked > 500, `only ${checked} cases`);
});

test('a group where everyone is named by someone is still cut down', () => {
  const honest = Array.from({ length: 20 }, (_, i) => p(`honest ${i}`, 100));
  // Eleven accounts that name each other in a ring, and all of the honest ones.
  const ring = Array.from({ length: 11 }, (_, i) => p(`ring ${i}`, 100, 1, [`ring ${(i + 1) % 11}`, `honest ${(2 * i) % 20}`, `honest ${(2 * i + 1) % 20}`]));
  const r = findGroup(1000n, [...honest, ...ring], 30);
  assert.equal(r.tooMany, false);
  assert.equal(r.group.length, 20);
});

test('notices when anyone would pay more than they were shown', () => {
  const [ana, ben, cleo] = [p('ana', 60), p('ben', 60), p('cleo', 60)];
  const shown = findGroup(90n, [ana, ben, cleo]);
  assert.equal(costsMore(shown, findGroup(90n, [ana, ben])), true);
  assert.equal(costsMore(shown, shown), false);
  assert.equal(costsMore(findGroup(90n, [ana, ben]), shown), false, 'someone joining only makes it cheaper');
});
