import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { crew, settleBest } from '../src/crew.js';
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
    server: { getLatestLedger: async () => ({ sequence: 5 }) },
  };
  return chain;
}
const load = (chain) => crew(chain, { contract, token, id });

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

test('one pledge that doesn’t work can’t stop everyone else', async () => {
  const able = ['ana', 'ben', 'cleo'].map((who, i) => ({ who, cap: 50n + BigInt(i), minPeople: 1, needs: [] }));
  const tried = [];
  const chainWith = (bad, code = '') => {
    const go = async ({ slips }) => {
      tried.push(slips.map((p) => p.who).join());
      if (slips.some((p) => bad.includes(p.who))) throw new Refused(code || 'Error(Auth, InvalidAction)');
    };
    return { settle: go, settlement: (x) => x, prepare: async (x) => { await go(x); return x; }, submit: async () => {} };
  };
  const run = (chain, goal = 90n) => settleBest(chain, { contract, id, payer: ana, goal, able });
  assert.equal((await run(chainWith([]))).without, null);
  assert.equal((await run(chainWith(['ben']))).without.who, 'ben');
  await assert.rejects(run(chainWith(['ben']), 140n), Refused, 'not if the others can’t cover it');
  tried.length = 0;
  await assert.rejects(run(chainWith(['ben'], 'Error(Contract, #104)')), /deadline/);
  assert.equal(tried.length, 1, 'no point in trying others after the deadline');
});
