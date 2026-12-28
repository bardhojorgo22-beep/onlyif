import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { pledgeChecker, settleBest } from '../src/check.js';
import { Refused, server, signPledge, submit } from '../src/onlyif.js';

const [contract, token] = [1, 2].map((n) => StrKey.encodeContract(Buffer.alloc(32, n)));
const id = 'ab'.repeat(32);
const ana = Keypair.random();
const pledge = await signPledge({ contract, token, id, cap: 100n, signer: ana, until: 1000 });

/** A ledger with Ana's pledge on the board. `money` and `round` can be changed. */
function ledger() {
  const chain = {
    reads: 0, money: () => 100n, round: 0,
    getBoard: async () => [{ who: ana.publicKey(), text: JSON.stringify({ name: 'Ana', pledge }) }],
    getRound: async () => chain.round,
    getMoney: async () => { chain.reads++; return chain.money(); },
    canSign: async () => chain.signs, signs: true,
    latestLedger: async () => ({ sequence: 5 }),
  };
  return chain;
}
const load = (chain) => pledgeChecker(chain, { contract, token, id }).check;

test('someone short of money is back in as soon as they have it', async () => {
  const chain = ledger();
  const look = load(chain);
  chain.money = () => 99n;
  assert.match((await look()).problems[0], /doesn’t have the money/);
  chain.money = () => 100n;
  assert.equal((await look()).able.length, 1);
});

test('no answer from the network is not the same as no money', async () => {
  const chain = ledger();
  const look = load(chain);
  chain.money = () => { throw new Error('offline'); };
  await assert.rejects(look(), /offline/);
  chain.money = () => { throw new Refused('Error(Contract, #13)'); }; // never held euros
  assert.match((await look()).problems[0], /doesn’t have the money/);
  chain.money = () => 100n;
  assert.deepEqual((await look()).problems, [null]);
});

test('a good pledge is read once, and again before settling', async () => {
  const chain = ledger();
  const look = load(chain);
  await look();
  await look();
  assert.equal(chain.reads, 1);
  chain.round = 1; // Ana withdrew
  assert.equal((await look({ checkAll: true })).problems[0], 'withdrew');
});

test('a dropped connection is never reported as a refusal', async (t) => {
  const tx = { hash: () => new Uint8Array(32) };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const soon = async (promise) => {
    let open = true;
    promise.catch(() => {}).finally(() => { open = false; });
    while (open) { t.mock.timers.tick(2000); await new Promise(setImmediate); }
    return promise;
  };
  t.mock.method(server, 'sendTransaction', async () => { throw new Error('offline'); });
  let answers = [new Error('offline'), { status: 'SUCCESS', ledger: 7 }];
  t.mock.method(server, 'pollTransaction', async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next instanceof Error) throw next;
    return next;
  });
  assert.equal((await soon(submit(tx))).ledger, 7, 'it had arrived after all');
  answers = [new Error('offline')];
  await assert.rejects(soon(submit(tx)), (e) => e.unknown && !(e instanceof Refused));

  // A busy server isn't a refusal either, and nor is one that already has it.
  const replies = ['TRY_AGAIN_LATER', 'DUPLICATE'];
  t.mock.method(server, 'sendTransaction', async () => ({ status: replies.shift() }));
  answers = [{ status: 'SUCCESS', ledger: 8 }];
  assert.equal((await soon(submit(tx))).ledger, 8);
  t.mock.method(server, 'sendTransaction', async () => ({ status: 'ERROR' }));
  await assert.rejects(soon(submit(tx)), Refused);
  t.mock.method(server, 'sendTransaction', async () => null);
  answers = [{ status: 'NOT_FOUND' }];
  await assert.rejects(soon(submit(tx)), /didn’t take it in time/);
});

test('one pledge that doesn’t work is found, and nobody is charged without them', async () => {
  const able = ['ana', 'ben', 'cleo'].map((who, i) => ({ who, cap: 50n + BigInt(i), minPeople: 1, needs: [] }));
  const refusing = (bad, detail = 'HostError: Error(Auth, InvalidAction)') => {
    const chain = { settled: 0, tried: 0, settlement: (x) => x };
    chain.prepare = async ({ slips }) => {
      chain.tried++;
      if (slips.some((p) => bad.includes(p.who))) throw new Refused(detail);
    };
    chain.settle = async (x) => { await chain.prepare(x); chain.settled++; };
    return chain;
  };
  const run = (chain, goal = 90n) => settleBest(chain, { contract, id, payer: ana, goal, able });

  const good = refusing([]);
  assert.equal(await run(good), null);
  assert.equal(good.settled, 1);

  // Refused once for a passing reason: it goes through, and nobody is blamed.
  const once = refusing([]);
  const { settle } = once;
  once.settle = async (x) => { once.settle = settle; throw new Refused('HostError: Error(Auth, InvalidAction)'); };
  assert.equal(await run(once), null);
  assert.equal(once.settled, 1);

  const bad = refusing(['ben']);
  assert.equal((await run(bad)).who, 'ben');
  assert.equal(bad.settled, 0, 'the others would pay more, so that needs another press');
  await assert.rejects(run(refusing(['ben']), 140n), Refused, 'nobody to blame if the others can’t cover it');

  // The network being slow or busy, or the plan being over, is nobody's fault.
  for (const detail of ['NOT_FOUND', 'TRY_AGAIN_LATER', 'FAILED', 'ERROR {"code":"txBadSeq"}', 'HostError: Error(Contract, #104)']) {
    const chain = refusing(['ana'], detail);
    await assert.rejects(run(chain), Refused, detail);
    assert.equal(chain.tried, 1, `${detail} blames nobody`);
  }
});

test('a pledge marked as broken stays out', async () => {
  const chain = ledger();
  const { check, markBroken } = pledgeChecker(chain, { contract, token, id });
  const { people } = await check();
  markBroken(people[0]);
  const after = await check();
  assert.equal(after.able.length, 0);
  assert.match(after.problems[0], /doesn’t work any more/);
});

test('someone who gave up their key is out before anyone settles', async () => {
  const chain = ledger();
  chain.signs = false;
  assert.match((await load(chain)()).problems[0], /doesn’t work any more/);
});
