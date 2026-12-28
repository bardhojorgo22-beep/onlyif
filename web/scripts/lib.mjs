// Helpers for the scripts: throwaway testnet accounts and deploying.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Address, Asset, Keypair, Operation, TransactionBuilder, hash } from '@stellar/stellar-sdk';
import { NETWORK, server, submit } from '../src/onlyif.js';

export const xlm = (n) => BigInt(Math.round(n * 1e7));
export const show = (n) => (Number(n) / 1e7).toFixed(7).replace(/\.?0+$/, '');
export const link = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

/** Makes and funds `n` new testnet accounts with Friendbot. */
export async function accounts(n) {
  const keys = Array.from({ length: n }, () => Keypair.random());
  await Promise.all(keys.map(fund));
  return keys;
}

async function fund(key) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`);
    if (res.ok) return;
    if (tries === 4) throw new Error(`Friendbot said ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
  }
}

async function run(payer, op) {
  const account = await server.getAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: NETWORK }).addOperation(op).setTimeout(60).build();
  const ready = await server.prepareTransaction(tx);
  ready.sign(payer);
  return submit(ready);
}

/** An ordinary payment, outside the contract. */
export async function pay(from, to, amount) {
  await classic(from, [Operation.payment({ destination: to, asset: Asset.native(), amount })]);
}

/** Makes `n` more accounts holding `amount` XLM each, paid for by `from`. */
export async function crowd(from, n, amount) {
  const keys = Array.from({ length: n }, () => Keypair.random());
  await classic(from, keys.map((k) => Operation.createAccount({ destination: k.publicKey(), startingBalance: amount })));
  return keys;
}

async function classic(from, ops) {
  const tx = new TransactionBuilder(await server.getAccount(from.publicKey()), { fee: '1000', networkPassphrase: NETWORK }).setTimeout(60);
  ops.forEach((op) => tx.addOperation(op));
  const ready = tx.build();
  ready.sign(from);
  await submit(ready);
}

/** Uploads the compiled contract and creates a new copy of it. */
export async function deploy(payer) {
  const wasm = await readFile(new URL('../wasm/onlyif.wasm', import.meta.url));
  const upload = await run(payer, Operation.uploadContractWasm({ wasm }));
  const create = await run(payer, Operation.createCustomContract({
    wasmHash: hash(wasm), address: new Address(payer.publicKey()), salt: randomBytes(32),
  }));
  return { contract: create.value, upload: upload.hash, create: create.hash };
}
