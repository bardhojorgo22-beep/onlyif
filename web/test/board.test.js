import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { signPledge, sortBoard } from '../src/onlyif.js';

const [contract, token] = [1, 2].map((n) => StrKey.encodeContract(Buffer.alloc(32, n)));
const [id, otherId] = ['ab', 'cd'].map((x) => x.repeat(32));
const [ana, ben, spammer] = [0, 0, 0].map(() => Keypair.random());
const sign = (signer, more) => signPledge({ contract, token, id, cap: 100n, signer, until: 1000, ...more });
const slip = async (signer, more, name = 'Ana') => JSON.stringify({ name, pledge: await sign(signer, more) });
const sort = (entries, ledger = 500) => sortBoard(entries, { contract, token, id, ledger });

test('real pledges are kept, whatever junk sits next to them', async () => {
  const real = [{ who: ana.publicKey(), text: await slip(ana) }, { who: ben.publicKey(), text: await slip(ben, {}, 'Ben') }];
  const junk = [
    '', 'null', '{}', '[]', '{"pledge":7}', '{"pledge":"AAAA"}', '{"name":{"a":1}}',
    randomBytes(700).toString('latin1'),
    real[0].text, // a copy of Ana's pledge under someone else's account
    await slip(spammer, { id: otherId }), // meant for another plan
  ].map((text) => ({ who: Keypair.random().publicKey(), text }));
  const sorted = sort([...junk.slice(0, 5), real[0], ...junk.slice(5), real[1]]);
  assert.deepEqual(sorted.pledges.map((p) => p.name), ['Ana', 'Ben']);
  assert.deepEqual(sorted.junk, junk.map((j) => j.who));
});

test('a pledge for another plan, or an expired one, is junk even from its signer', async () => {
  const who = ana.publicKey();
  assert.deepEqual(sort([{ who, text: await slip(ana, { id: otherId }) }]).junk, [who]);
  assert.deepEqual(sort([{ who, text: await slip(ana) }], 1000).junk, [who]);
});

test('odd names are made safe to show', async () => {
  const pledge = await sign(ana);
  const nameFor = (name) => sort([{ who: ana.publicKey(), text: JSON.stringify({ name, pledge }) }]).pledges[0].name;
  assert.equal(nameFor('x'.repeat(500)), 'x'.repeat(24));
  assert.equal(nameFor({ toString: 1 }), 'Someone');
  assert.equal(nameFor('   '), 'Someone');
});
