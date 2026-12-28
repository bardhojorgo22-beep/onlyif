// Throwaway testnet accounts. The money in them is test money from Friendbot.
import { Address, Keypair, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { EURO_TAP } from './config.js';
import { NETWORK, send, server, submit } from './onlyif.js';

/** Gives an account 10,000 test XLM, creating it if needed. */
export async function fund(key) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (res?.ok) return key;
    if (tries === 4) throw new Error('Stellar’s test money tap (Friendbot) isn’t answering. Try again in a minute.');
    await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
  }
}

/** Makes `n` accounts holding `amount` XLM each, paid for by `from`. */
export async function crowd(from, n, amount) {
  const keys = Array.from({ length: n }, () => Keypair.random());
  const tx = new TransactionBuilder(await server.getAccount(from.publicKey()), { fee: '1000', networkPassphrase: NETWORK }).setTimeout(60);
  keys.forEach((k) => tx.addOperation(Operation.createAccount({ destination: k.publicKey(), startingBalance: amount })));
  const ready = tx.build();
  ready.sign(from);
  await submit(ready);
  return keys;
}

/** Tops accounts up to 1,000 test euros. */
export const giveEuros = (keys, payer = keys[0]) => send({
  contract: EURO_TAP, name: 'fill', payer, signers: keys,
  args: [xdr.ScVal.scvVec(keys.map((k) => new Address(k.publicKey()).toScVal()))],
});
