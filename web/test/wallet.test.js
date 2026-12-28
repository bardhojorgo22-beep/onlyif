// A stand-in for the Freighter extension: the same messages, and the checks its
// source (5.55) makes before signing. It isn't Freighter itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, Keypair, StrKey, hash, xdr } from '@stellar/stellar-sdk';
import { NETWORK, isGenuine, readPledge, signPledge } from '../src/onlyif.js';

const key = Keypair.random();
const wallet = { installed: true, network: NETWORK, account: key, agree: true, encode: (s) => Buffer.from(s).toString('base64') };

function answer({ type, entryXdr }) {
  switch (type) {
    case 'REQUEST_CONNECTION_STATUS': return { isConnected: wallet.installed };
    case 'REQUEST_ALLOWED_STATUS': return { isAllowed: true };
    case 'REQUEST_ACCESS': return { publicKey: key.publicKey() };
    case 'REQUEST_NETWORK_DETAILS': return { networkDetails: { networkPassphrase: wallet.network } };
    case 'SUBMIT_AUTH_ENTRY': {
      const request = xdr.HashIdPreimage.fromXdr(entryXdr, 'base64');
      assert.equal(request.type, 'envelopeTypeSorobanAuthorizationWithAddress');
      assert.equal(Address.fromScAddress(request.value.address).toString(), key.publicKey());
      if (!wallet.agree) return { apiError: { code: -4, message: 'The user rejected this request.' } };
      const signature = wallet.account.sign(hash(Buffer.from(entryXdr, 'base64')));
      return { signedAuthEntry: wallet.encode(signature), signerAddress: wallet.account.publicKey() };
    }
    default: throw new Error(`unexpected ${type}`);
  }
}

const listeners = new Set();
globalThis.window = {
  location: { origin: 'https://example.org' },
  addEventListener: (_, f) => listeners.add(f),
  removeEventListener: (_, f) => listeners.delete(f),
  postMessage({ messageId, ...message }) {
    const data = { source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: messageId, ...answer(message) };
    queueMicrotask(() => [...listeners].forEach((f) => f({ source: window, data })));
  },
};
const { connectWallet } = await import('../src/wallet.js');

const [contract, token] = [1, 2].map((n) => StrKey.encodeContract(Buffer.alloc(32, n)));
const plan = { contract, token, id: 'ab'.repeat(32) };
const pledge = (signer) => signPledge({ ...plan, cap: 100n, minPeople: 3, signer, until: 1000 });

test('a pledge approved in the wallet is as good as one signed here', async () => {
  const signer = await connectWallet();
  for (const encode of [wallet.encode, (s) => Buffer.from(s).toJSON()]) { // new and old versions
    wallet.encode = encode;
    const slip = readPledge(await pledge(signer));
    assert.equal(slip.who, key.publicKey());
    assert.ok(isGenuine(slip, plan));
  }
});

test('nothing is signed when the wallet says no or changes account', async () => {
  const signer = await connectWallet();
  wallet.agree = false;
  await assert.rejects(pledge(signer), /didn’t approve/);
  wallet.agree = true;
  wallet.account = Keypair.random();
  await assert.rejects(pledge(signer), /switched to another account/);
  wallet.account = key;
});

test('it says what is wrong when it can’t connect', async () => {
  wallet.network = 'Public Global Stellar Network ; September 2015';
  await assert.rejects(connectWallet(), /Switch it to Test Net/);
  wallet.network = NETWORK;
  wallet.installed = false;
  await assert.rejects(connectWallet(), /No wallet found/);
  wallet.installed = true;
});
