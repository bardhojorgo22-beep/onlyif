// Everything OnlyIf does on Stellar. Runs unchanged in the browser and in Node.
import {
  Account, Address, Asset, BASE_FEE, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  authorizeEntry, authorizeInvocation, buildAuthorizationEntryPreimage, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';

export const NETWORK = Networks.TESTNET;
export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const XLM = Asset.native().contractId(NETWORK);
/** Ledgers close about every 5 seconds. Counting on 4 keeps pledges valid until the deadline. */
const LEDGER_SECONDS = 4;
/** A transaction that isn't in a ledger after this long never will be. */
const TX_SECONDS = 60;
const POLL_SECONDS = 0.75;
/**
 * The largest group the site will settle. The network allows 16 KB of events in
 * one transaction, and simulation doesn't check it. 31 people paying in test
 * euros fit and 32 didn't (`npm run capacity`).
 */
export const MAX_GROUP = 30;
/** The contract's limit on how many people one pledge can name. */
export const MAX_NEEDS = 5;

/** Without a timeout, one request that never answers would stop a page for good. */
export const server = new rpc.Server(RPC_URL, { timeout: 15_000 });

const REASONS = {
  101: 'These terms can’t work.',
  102: 'There is no such plan.',
  103: 'This plan is already settled.',
  104: 'The deadline has passed.',
  105: 'The pledges aren’t in order.',
  106: 'The same person is in there twice.',
  107: 'Someone wants more people to join first.',
  108: 'Someone is waiting for a person who isn’t in yet.',
  109: 'The caps don’t add up to the goal yet.',
  110: 'Someone withdrew their pledge.',
  111: 'The board is full.',
  112: 'This exact plan exists already.',
  113: 'It’s too early. This plan gives people more time to join.',
  // The token's own refusal.
  10: 'Someone doesn’t have the money any more.',
  13: 'That account can’t receive this currency yet.',
};

/**
 * The network refused a call, so it changed nothing. `code` is the contract's own
 * error, if it gave one. Any other kind of error means we don't know.
 */
export class Refused extends Error {
  constructor(detail) {
    const code = Number(/Error\(Contract, #(\d+)\)/.exec(detail)?.[1]) || null;
    super(REASONS[code] ?? (detail === 'NOT_FOUND' ? 'The network didn’t take it in time.' : 'The network refused this.'));
    this.code = code;
    /** Whether the contract itself looked at the call and said no. */
    this.byContract = /Error\(\w+, /.test(detail);
    this.detail = detail;
  }
}

const u32 = (n) => nativeToScVal(n, { type: 'u32' });
const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
const bytes = (hex) => xdr.ScVal.scvBytes(Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16)));
const toHex = (list) => Array.from(list, (b) => b.toString(16).padStart(2, '0')).join('');
const i128 = (n) => nativeToScVal(n, { type: 'i128' });
const addr = (a) => new Address(a).toScVal();
const people = (list) => xdr.ScVal.scvVec(list.map(addr));
/** A contract struct: a map whose keys are symbols in alphabetical order. */
const struct = (fields) => xdr.ScVal.scvMap(Object.keys(fields).sort().map((k) =>
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: fields[k] })));

// ---- pledges ---------------------------------------------------------------

const call = (contract, name, args, inner = []) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: name, args }),
  ),
  subInvocations: inner,
});

/**
 * Signs a pledge. The result is text that can go in a message, a QR code or on
 * the plan's board. It allows exactly one thing: `settle` on this plan, under
 * these terms, pulling at most `cap`. Signing sends nothing and costs nothing.
 *
 * `signer` is a Keypair, or a wallet from wallet.js.
 */
export async function signPledge({ contract, token, id, cap, minPeople = 1, needs = [], round = 0, signer, until }) {
  const who = signer.publicKey();
  const entry = await authorizeInvocation({
    signer: signer.approve ?? signer,
    publicKey: who,
    networkPassphrase: NETWORK,
    validUntilLedgerSeq: until,
    invocation: permission({ contract, token, id, who, cap, minPeople, needs, round }),
  });
  return entry.toXdr('base64');
}

/** Exactly what a pledge allows, in the form the network checks. */
const permission = ({ contract, token, id, who, cap, minPeople, needs, round }) =>
  call(contract, 'settle', [bytes(id), i128(cap), u32(minPeople), people(needs), u32(round)], [
    call(token, 'transfer', [addr(who), addr(contract), i128(cap)]),
  ]);

/**
 * Whether a pledge found on the board is genuine: it allows what it should for
 * this plan and nothing else, and the person it names really signed it.
 */
export function isGenuine(pledge, { contract, token, id }) {
  try {
    const { entry, who, until } = pledge;
    const wanted = permission({ ...pledge, contract, token, id });
    if (entry.rootInvocation.toXdr('base64') !== wanted.toXdr('base64')) return false;
    // Terms the contract always refuses would block everyone who settles with them.
    if (pledge.cap <= 0n || pledge.needs.length > MAX_NEEDS) return false;
    const signatures = scValToNative(entry.credentials.value.signature);
    if (signatures.length !== 1) return false;
    const [{ public_key: key, signature }] = signatures;
    const payload = hash(buildAuthorizationEntryPreimage(entry, until, NETWORK).toXdr());
    const signer = Keypair.fromPublicKey(who);
    return signer.rawPublicKey().every((b, i) => b === key[i]) && signer.verify(payload, signature);
  } catch {
    return false;
  }
}

/** Reads the terms back out of a signed pledge, so nothing has to be taken on trust. */
export function readPledge(slip) {
  const entry = xdr.SorobanAuthorizationEntry.fromXdr(slip, 'base64');
  const cred = entry.credentials.value;
  const { contractAddress, functionName, args } = entry.rootInvocation.function.value;
  const [id, cap, minPeople, needs, round] = args.map(scValToNative);
  return {
    slip, entry,
    who: Address.fromScAddress(cred.address).toString(),
    until: cred.signatureExpirationLedger,
    contract: Address.fromScAddress(contractAddress).toString(),
    action: functionName.toString(),
    id: toHex(id), cap, minPeople, needs, round,
  };
}

// ---- calls -----------------------------------------------------------------

/** Reading needs an account in the envelope, but not one that exists. */
const NOBODY = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/** Runs a read-only contract function. */
async function read(contract, name, args) {
  const tx = build(new Account(NOBODY, '0'), invoke(contract, name, args));
  return scValToNative((await simulate(tx)).result.retval);
}

const invoke = (contract, fn, args, auth = []) => Operation.invokeContractFunction({ contract, function: fn, args, auth });

/** An empty transaction that runs out after TX_SECONDS by the ledger's clock, not this device's. */
export const newTransaction = (account, fee = BASE_FEE) =>
  new TransactionBuilder(account, { fee, networkPassphrase: NETWORK }).setTimebounds(0, Math.floor(now()) + TX_SECONDS);

const build = (account, op) => newTransaction(account).addOperation(op).build();

const RPC_BUSY = -32004;
/** The extra work and fee (in stroops, 0.02 XLM) that go with spare room. */
const SPARE_WORK = 3_000_000;
const SPARE_FEE = 200_000;

async function simulate(tx, tries = 4) {
  let sim;
  try {
    sim = await server.simulateTransaction(tx);
  } catch (e) {
    if (e.code !== RPC_BUSY || !tries) throw e;
    await new Promise((r) => setTimeout(r, 500 + Math.random() * 1000));
    return simulate(tx, tries - 1);
  }
  if (rpc.Api.isSimulationError(sim)) throw new Refused(sim.error);
  return sim;
}

/**
 * Builds a contract call, checks it against the current ledger and signs it for
 * `payer`, who pays the fee. `signers` approve their own part of it; `auth`
 * holds approvals signed earlier, such as pledges. A call that would fail now
 * is refused here, before it costs anything. `spare` reserves room for that many
 * more bytes than the call needs now, in case others get in first.
 */
export async function prepare({ contract, name, args, payer, signers = [], auth, spare = 0 }) {
  const attempt = async (list) => {
    const [account] = await Promise.all([server.getAccount(payer.publicKey()), setClock()]);
    const tx = build(account, invoke(contract, name, args, list));
    return { tx, sim: await simulate(tx) };
  };
  let { tx, sim } = await attempt(auth);
  if (!auth && sim.result.auth.length) {
    const until = sim.latestLedger + 60;
    const signed = sim.result.auth.map((entry) => {
      if (entry.credentials.type === 'sorobanCredentialsSourceAccount') return entry;
      const who = Address.fromScAddress(entry.credentials.value.address).toString();
      const key = signers.find((s) => s.publicKey() === who);
      if (!key) throw new Error(`${who} has to approve this too.`);
      return authorizeEntry(entry, key.approve ?? key, until, NETWORK);
    });
    ({ tx, sim } = await attempt(await Promise.all(signed)));
  }
  if (spare) {
    const { instructions, diskReadBytes, writeBytes } = sim.transactionData.build().resources;
    sim.transactionData.setResources(instructions + SPARE_WORK, diskReadBytes, writeBytes + spare);
    sim.minResourceFee = String(Number(sim.minResourceFee) + SPARE_FEE);
  }
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(payer);
  return ready;
}

/** Sends a prepared call and waits until it is final, or too old to go through. */
export async function submit(tx) {
  const id = toHex(tx.hash());
  // If the connection drops here, it may have arrived anyway. Polling will tell.
  let sent;
  for (let tries = 0; tries < 5; tries++) {
    sent = await server.sendTransaction(tx).catch(() => null);
    if (sent?.status !== 'TRY_AGAIN_LATER') break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (sent && !['PENDING', 'DUPLICATE'].includes(sent.status)) throw new Refused(`${sent.status} ${JSON.stringify(sent.errorResult ?? '')}`);
  const done = await poll(id);
  if (done.status !== 'SUCCESS') throw Object.assign(new Refused(done.status), { hash: id });
  return { hash: id, ledger: done.ledger, value: done.returnValue ? scValToNative(done.returnValue) : null };
}

async function poll(id) {
  for (let lost = 0; ; lost++) {
    try {
      return await server.pollTransaction(id, { attempts: (TX_SECONDS + 15) / POLL_SECONDS, sleepStrategy: () => POLL_SECONDS * 1000 });
    } catch {
      if (lost === 10) throw Object.assign(new Error('The connection dropped, so it isn’t clear yet whether that went through.'), { unknown: true });
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

export const send = async (call) => submit(await prepare(call));

// ---- the contract ----------------------------------------------------------

/**
 * Starts a plan. Its `id` is the hash of its terms, as hex. Until `settleFrom`
 * (Unix seconds) nobody can settle it, so there is time for more people to join.
 */
export async function openPlan({ contract, token, title, organiser, payee, goal, settleFrom = 0, deadline, payer = organiser }) {
  const plan = struct({
    title: nativeToScVal(title, { type: 'string' }),
    organiser: addr(organiser.publicKey()),
    payee: addr(payee),
    token: addr(token),
    goal: i128(goal),
    settle_from: u64(settleFrom),
    deadline: u64(deadline),
  });
  const done = await send({ contract, name: 'open', args: [plan], payer, signers: [organiser] });
  return { ...done, id: toHex(done.value) };
}

/** The call that settles a plan with these signed pledges, in any order. */
export function settlement({ contract, id, slips, payer }) {
  const list = slips.map((s) => (typeof s === 'string' ? readPledge(s) : s))
    .sort((a, b) => (a.cap < b.cap ? -1 : a.cap > b.cap ? 1 : 0));
  const pledges = xdr.ScVal.scvVec(list.map((p) => struct({
    who: addr(p.who), cap: i128(p.cap), min_people: u32(p.minPeople), needs: people(p.needs), round: u32(p.round),
  })));
  return { contract, name: 'settle', args: [bytes(id), pledges], payer, auth: list.map((p) => p.entry) };
}

export const settle = (group) => send(settlement(group));

export const withdraw = ({ contract, id, signer, payer = signer }) =>
  send({ contract, name: 'withdraw', args: [bytes(id), addr(signer.publicKey())], payer, signers: [signer] });

/**
 * Puts text on the plan's board under the signer's name. Others may post in the
 * same few seconds and make the board larger, so this reserves room for about 40
 * more names. If that isn't enough it tries again, which is harmless.
 */
export async function post({ contract, id, text, signer, payer = signer, tries = 5 }) {
  try {
    return await send({
      contract, name: 'post', payer, signers: [signer], spare: 2000,
      args: [bytes(id), addr(signer.publicKey()), xdr.ScVal.scvBytes(new TextEncoder().encode(text))],
    });
  } catch (e) {
    if (!e.hash || tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, Math.random() * 3000));
    return post({ contract, id, text, signer, payer, tries: tries - 1 });
  }
}

/** Moves money outside the plan, straight between two accounts. */
export const transfer = ({ token, from, to, amount }) =>
  send({ contract: token, name: 'transfer', args: [addr(from.publicKey()), addr(to), i128(amount)], payer: from });

/** Lets the organiser take entries off the board. */
export const remove = ({ contract, id, who, organiser }) => send({
  contract, name: 'remove', args: [bytes(id), people(who)], payer: organiser,
});

export const getPlan = (contract, id) => read(contract, 'plan', [bytes(id)]);
export const getRound = (contract, id, who) => read(contract, 'round', [bytes(id), addr(who)]);
export const getSettled = (contract, id) => read(contract, 'settled', [bytes(id)]);
/** What's on a plan's board: who put it there, and the text. Anyone can write anything. */
export async function getBoard(contract, id) {
  const entries = await read(contract, 'board', [bytes(id)]);
  return entries.map(([who, text]) => ({ who, text: new TextDecoder().decode(text) }));
}

/** A name that is safe to show: short, and without characters that flip or hide text. */
const cleanName = (name) => (typeof name === 'string' && name.replace(/\p{C}/gu, '').trim().slice(0, 24)) || 'Someone';

/**
 * Splits a board into real pledges for this plan and junk. Junk is anything
 * that isn't a pledge, was changed, has expired, or was put up by somebody
 * other than the person who signed it. A broken entry can't stop the others.
 */
export function sortBoard(entries, { contract, token, id, ledger, seen = new Map() }) {
  const pledges = [];
  const junk = [];
  for (const { who, text } of entries) {
    // Checking a signature is slow on a phone, so `seen` can keep the answers.
    const key = `${who} ${text}`;
    if (!seen.has(key)) seen.set(key, readEntry(who, text, { contract, token, id }));
    const p = seen.get(key);
    if (p && p.until > ledger) pledges.push(p); else junk.push(who);
  }
  return { pledges, junk };
}

/** One board entry as a pledge, or null if it isn't a real one. */
function readEntry(who, text, plan) {
  try {
    const { name, pledge } = JSON.parse(text);
    const p = readPledge(pledge);
    return p.who === who && isGenuine(p, plan) ? { ...p, name: cleanName(name) } : null;
  } catch {
    return null;
  }
}

/** Whether this account's own key can still approve payments. Its owner can give that up. */
export async function canSign(who) {
  const [weight, , needed] = (await server.getAccountEntry(who)).thresholds.value;
  return weight > 0 && weight >= needed;
}
export const getMoney = (token, who) => read(token, 'balance', [addr(who)]);

let ahead = 0;
let clockSet = 0;
/** Unix seconds by the ledger's clock, which is the one that counts. A phone's can be wrong. */
export const now = () => Date.now() / 1000 + ahead;

export async function latestLedger() {
  const ledger = await server.getLatestLedger();
  ahead = Number(ledger.closeTime) - Date.now() / 1000;
  clockSet = Date.now();
  return ledger;
}

/** Compares clocks with the ledger, unless that was done in the last minute. */
export const setClock = async () => { if (Math.abs(Date.now() - clockSet) > 60_000) await latestLedger(); };

/** The ledger a pledge should expire at so that it lasts until `deadline`. */
export async function ledgerAt(deadline) {
  const { sequence } = await latestLedger();
  return sequence + Math.ceil((deadline - now()) / LEDGER_SECONDS) + 12;
}

/**
 * Who paid what in one settlement, added up from the euros that really moved.
 * `events` are a transaction's contract events, in order. Other contracts and
 * other plans may be in the same transaction, so only transfers just before this
 * plan's own "settled" event count.
 */
export function paidIn(events, { contract, token, id }) {
  let paid = new Map();
  let billPaid = false;
  for (const { source, topics, data } of events) {
    if (source === token && topics[0] === 'transfer') {
      const [, from, to] = topics;
      const amount = data?.amount ?? data;
      if (to === contract) paid.set(from, (paid.get(from) ?? 0n) + amount);
      else if (from === contract && !billPaid) billPaid = true; // the first one out is the bill
      else if (from === contract) paid.set(to, (paid.get(to) ?? 0n) - amount);
    } else if (source === contract && topics[0] === 'settled') {
      if (toHex(topics[1]) === id) return paid;
      paid = new Map();
      billPaid = false;
    }
  }
  return new Map();
}

/**
 * What really happened when a plan was settled. Returns null if it isn't
 * settled. `paid` is empty if the RPC server no longer keeps the transaction.
 */
export async function getReceipt({ contract, token, id }) {
  const ledger = await getSettled(contract, id);
  if (!ledger) return null;
  try {
    const { events } = await server.getEvents({
      startLedger: ledger, endLedger: ledger + 1, filters: [{ type: 'contract', contractIds: [contract] }], limit: 100,
    });
    const event = events.find((e) => scValToNative(e.topic[0]) === 'settled' && toHex(scValToNative(e.topic[1])) === id);
    const tx = await server.getTransaction(event.txHash);
    const plain = tx.events.contractEventsXdr.flat().map((e) => ({
      source: StrKey.encodeContract(e.contractId.value), topics: e.body.value.topics.map(scValToNative), data: scValToNative(e.body.value.data),
    }));
    return { ledger, hash: event.txHash, at: event.ledgerClosedAt, paid: paidIn(plain, { contract, token, id }) };
  } catch (e) {
    console.warn('No details for the settlement', e);
    return { ledger, hash: null, paid: new Map() };
  }
}
