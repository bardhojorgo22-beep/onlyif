// Settles a real plan in EURC, the euro that Circle issues, on testnet.
// Run: npm run eurc
// The first run makes an account and prints its address. Get test EURC for it at
// https://faucet.circle.com (a person has to do that), then run it again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk';
import { crowd, link, show, units } from './lib.mjs';
import { fund } from '../src/accounts.js';
import { balanceOf } from '../src/check.js';
import { CONTRACT as contract } from '../src/config.js';
import { findGroup } from '../src/group.js';
import * as onlyif from '../src/onlyif.js';

// From https://developers.circle.com/stablecoins/eurc-contract-addresses
const EURC = new Asset('EURC', 'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO');
const token = EURC.contractId(onlyif.NETWORK);
/** A throwaway testnet key. Git ignores this file. */
const KEY_FILE = new URL('../.env.eurc-testnet', import.meta.url);

const euros = (key) => balanceOf(onlyif, token, key.publicKey());
/** Stellar accounts have to say which currencies they accept. */
async function accept(keys, payer) {
  const tx = onlyif.newTransaction(await onlyif.server.getAccount(payer.publicKey()), '1000');
  keys.forEach((k) => tx.addOperation(Operation.changeTrust({ asset: EURC, source: k.publicKey() })));
  const ready = tx.build();
  ready.sign(...new Set([payer, ...keys]));
  return onlyif.submit(ready);
}

await onlyif.latestLedger();
if (!existsSync(KEY_FILE)) {
  const key = await fund(Keypair.random());
  await accept([key], key);
  writeFileSync(KEY_FILE, key.secret());
}
const bank = Keypair.fromSecret(readFileSync(KEY_FILE, 'utf8').trim());
const has = await euros(bank);
console.log(`${bank.publicKey()} has ${show(has)} EURC`);
if (has < units(15)) {
  console.log('It needs 15. Go to https://faucet.circle.com, choose EURC and Stellar Testnet, and paste that address.');
  process.exit();
}

const keys = await crowd(bank, 4, '10');
const [ana, ben, cleo, payee] = keys;
await accept(keys, bank);
for (const [key, amount] of [[ana, 6], [ben, 5], [cleo, 4]]) {
  await onlyif.transfer({ token, from: bank, to: key.publicKey(), amount: units(amount) });
}

const deadline = Math.floor(onlyif.now()) + 3600;
const plan = await onlyif.openPlan({ contract, token, title: 'One bill, three people, in EURC', organiser: bank, payee: payee.publicKey(), goal: units(12), deadline });
const until = await onlyif.ledgerAt(deadline);
const sign = (signer, cap, more) => onlyif.signPledge({ contract, token, id: plan.id, cap: units(cap), signer, until, ...more });
const slips = [await sign(ana, 6, { minPeople: 3 }), await sign(ben, 5, { needs: [ana.publicKey()] }), await sign(cleo, 4)];
const { ready, group } = findGroup(units(12), slips.map(onlyif.readPledge), onlyif.MAX_GROUP);
if (!ready) throw new Error('These pledges should fit together.');

const everyone = Object.entries({ Ana: ana, Ben: ben, Cleo: cleo, Payee: payee });
const before = await Promise.all(everyone.map(([, k]) => euros(k)));
const done = await onlyif.settle({ contract, id: plan.id, slips: group, payer: bank });
console.log(`plan opened: ${link(plan.hash)}\nsettled in EURC: ${link(done.hash)}`);
const after = await Promise.all(everyone.map(([, k]) => euros(k)));
everyone.forEach(([name], i) => console.log(`  ${name.padEnd(6)}${show(after[i] - before[i])} EURC`));
if (after[3] - before[3] !== units(12)) throw new Error('The payee should have received 12 EURC.');

// Hand it all back, so this can run again.
for (const key of keys) {
  const amount = await euros(key);
  if (amount) await onlyif.transfer({ token, from: key, to: bank.publicKey(), amount });
}
