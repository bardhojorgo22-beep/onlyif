// Throwaway testnet accounts. The money in them is test money from Friendbot.
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { NETWORK, server, submit } from './onlyif.js';

/** Gives an account 10,000 test XLM, creating it if needed. */
export async function fund(key) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`).catch(() => null);
    if (res?.ok) return key;
    if (tries === 4) throw new Error('Stellar’s test money tap (Friendbot) isn’t answering. Try again in a minute.');
    await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
  }
}

/** Makes `n` accounts holding `amount` XLM each, paid for by `from`. */
export async function crowd(from, n, amount) {
  const keys = Array.from({ length: n }, () => Keypair.random());
  const sent = await classic(from, keys.map((k) =>
    Operation.createAccount({ destination: k.publicKey(), startingBalance: amount })));
  return { keys, hash: sent.hash };
}

/** An ordinary payment, outside the contract. */
export const pay = (from, to, amount) =>
  classic(from, [Operation.payment({ destination: to, asset: Asset.native(), amount })]);

async function classic(from, ops) {
  const tx = new TransactionBuilder(await server.getAccount(from.publicKey()), { fee: '1000', networkPassphrase: NETWORK }).setTimeout(60);
  ops.forEach((op) => tx.addOperation(op));
  const ready = tx.build();
  ready.sign(from);
  return submit(ready);
}
