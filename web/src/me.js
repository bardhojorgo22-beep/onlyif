// This browser's own testnet account.
import { Keypair } from '@stellar/stellar-sdk';
import { fund, giveEuros } from './accounts.js';
import { EURO as token } from './config.js';
import { balanceOf } from './check.js';
import * as onlyif from './onlyif.js';

/** Enough XLM to exist on Stellar and pay fees for a while. */
const FEES = 50_000_000n;

/** This browser's testnet account. Made on first use and kept in the browser. */
export function myKey() {
  const saved = localStorage.getItem('onlyif-key');
  if (saved) return Keypair.fromSecret(saved);
  const key = Keypair.random();
  localStorage.setItem('onlyif-key', key.secret());
  return key;
}

export const eurosOf = (who) => balanceOf(onlyif, token, who);

/** Makes sure this account exists and has at least `euros`. */
export async function ready(key, euros = 0n, payer = key) {
  const who = key.publicKey();
  const [xlm, has] = await Promise.all([onlyif.getMoney(onlyif.XLM, who).catch(() => 0n), eurosOf(who)]);
  if (xlm < FEES) await fund(key);
  if (has < euros) await giveEuros([key], payer);
}
