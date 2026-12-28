// Helpers for the scripts: throwaway testnet accounts and deploying.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Address, Asset, Keypair, Operation, TransactionBuilder, hash } from '@stellar/stellar-sdk';
import { NETWORK, send, server, submit } from '../src/onlyif.js';
import { fund } from '../src/accounts.js';

export { crowd, giveEuros } from '../src/accounts.js';

/** Stellar amounts have seven decimals. */
export const units = (n) => BigInt(Math.round(n * 1e7));
export const show = (n) => (Number(n) / 1e7).toFixed(7).replace(/\.?0+$/, '');
export const link = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

/** Makes and funds `n` new accounts. */
export const accounts = (n) => Promise.all(Array.from({ length: n }, () => fund(Keypair.random())));

async function run(payer, op) {
  const account = await server.getAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: NETWORK }).addOperation(op).setTimeout(60).build();
  const ready = await server.prepareTransaction(tx);
  ready.sign(payer);
  return submit(ready);
}

/**
 * Sends a call the contract will refuse, so the refusal is on the ledger for
 * anyone to look up. Simulation would stop it, so the resources come from
 * reading the plan, which is all `settle` touches before it says no.
 */
export async function sendAnyway(call, payer) {
  const build = async (name, args, auth, data) => {
    const tx = new TransactionBuilder(await server.getAccount(payer.publicKey()), { fee: '1000000', networkPassphrase: NETWORK });
    if (data) tx.setSorobanData(data);
    return tx.addOperation(Operation.invokeContractFunction({ contract: call.contract, function: name, args, auth })).setTimeout(60).build();
  };
  // The test network has several servers, and one can be a moment behind.
  let sim;
  for (let tries = 0; tries < 4 && !sim?.transactionData; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, 2000));
    sim = await server.simulateTransaction(await build('plan', [call.args[0]], []));
  }
  if (!sim.transactionData) throw new Error(sim.error);
  const data = sim.transactionData.setResources(20_000_000, 100_000, 0).setResourceFee(900_000).build();
  const tx = await build(call.name, call.args, call.auth, data);
  tx.sign(payer);
  return submit(tx);
}

/** Uploads a compiled contract and creates a new copy of it. */
export async function deploy(payer, name = 'onlyif', args = []) {
  const wasm = await readFile(new URL(`../wasm/${name}.wasm`, import.meta.url));
  const upload = await run(payer, Operation.uploadContractWasm({ wasm }));
  const create = await run(payer, Operation.createCustomContract({
    wasmHash: hash(wasm), address: new Address(payer.publicKey()), salt: randomBytes(32), constructorArgs: args,
  }));
  return { contract: create.value, upload: upload.hash, create: create.hash };
}

/**
 * Makes a test euro: an ordinary Stellar asset whose only source is the tap
 * contract. The issuer's key is thrown away afterwards.
 */
export async function deployEuro(issuer) {
  const asset = new Asset('TESTEUR', issuer.publicKey());
  const { value: token } = await run(issuer, Operation.createStellarAssetContract({ asset }));
  const tap = await deploy(issuer, 'testmoney', [new Address(token).toScVal()]);
  await send({ contract: token, name: 'set_admin', args: [new Address(tap.contract).toScVal()], payer: issuer });
  return { token, tap: tap.contract };
}
