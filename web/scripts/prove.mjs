// Proves the hard part on testnet: people sign alone, one transaction charges
// them all, and it is refused whenever anyone's condition fails.
// Run: npm run prove   (add a contract ID to use an existing one)
import { accounts, deploy, giveEuros, link, sendAnyway, show, units } from './lib.mjs';
import { EURO as token } from '../src/config.js';
import * as onlyif from '../src/onlyif.js';
import { findGroup } from '../src/group.js';

const { Refused } = onlyif;
let failed = 0;
const say = (ok, what, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more && `\n     ${more}`}`); };
async function refused(what, code, action) {
  try { const r = await action(); say(false, what, `went through: ${link(r.hash)}`); }
  catch (e) { say(e instanceof Refused && (code === null || e.code === code), `refused: ${what}`, e.code ? `contract error ${e.code}: ${e.message}` : (/HostError: (.*)/.exec(e.detail ?? '')?.[1] ?? e.message)); }
}

const [organiser, payee, ana, ben, cleo, dan] = await accounts(6);
await giveEuros([payee, ana, ben, cleo, dan]);
let contract = process.argv[2];
if (!contract) {
  const d = await deploy(organiser);
  contract = d.contract;
  console.log(`contract ${contract}\n  created in ${link(d.create)}`);
}
const deadline = Math.floor(Date.now() / 1000) + 3600;
const until = await onlyif.ledgerAt(deadline);
const open = (title) => onlyif.openPlan({ contract, token, title, organiser, payee: payee.publicKey(), goal: units(900), deadline });
const plan = await open('New lift');
const { id } = plan;
console.log(`plan ${id.slice(0, 8)}…: 900 euros  ${link(plan.hash)}\n`);

const sign = (signer, cap, more = {}) => onlyif.signPledge({ contract, token, id, cap: units(cap), signer, until, ...more });
const A = await sign(ana, 400, { minPeople: 4 });
const B = await sign(ben, 250, { needs: [ana.publicKey()] });
const C = await sign(cleo, 300, { needs: [ben.publicKey()] });
const D = await sign(dan, 100);
const settle = (slips) => onlyif.settle({ contract, id, slips, payer: organiser });
const money = async (k) => onlyif.getMoney(token, k.publicKey());

const feesOf = (k) => onlyif.getMoney(onlyif.XLM, k.publicKey());
const xlmBefore = await Promise.all([ana, ben, cleo, dan].map(feesOf));
const before = await Promise.all([ana, ben, cleo, dan, payee].map(money));
await refused('three people when Ana wants four', 107, () => settle([A, B, C]));
await refused('Ben without Ana', 108, () => settle([B, C, D]));
await refused('caps below the goal', 109, () => settle([D]));
await refused('the same person twice', 106, () => settle([A, B, C, C]));
const raised = onlyif.readPledge(D); raised.cap = units(200);
await refused('Dan’s cap raised after he signed', null, () => settle([A, B, C, raised]));
say((await Promise.all([ana, ben, cleo, dan, payee].map(money))).every((m, i) => m === before[i]), 'after all that, nobody’s balance changed');

const found = findGroup(units(900), [A, B, C, D].map(onlyif.readPledge));
say([A, B, C, D].map(onlyif.readPledge).every((p) => onlyif.isGenuine(p, { contract, token, id })), 'each pledge reads back as genuine');
say(!onlyif.isGenuine(raised, { contract, token, id }), 'the altered one doesn’t');
say(found.ready && found.group.length === 4, 'four separate signatures fit together');
const done = await settle([A, B, C, D]);
console.log(`\nsettled in one transaction: ${link(done.hash)}`);
const after = await Promise.all([ana, ben, cleo, dan, payee].map(money));
['Ana', 'Ben', 'Cleo', 'Dan', 'Payee'].forEach((n, i) => console.log(`  ${n.padEnd(6)}${show(after[i] - before[i])} euros`));
const expected = [-units(400), -units(250), -units(300), -units(100)];
const paid = after.map((m, i) => m - before[i]);
say(paid[3] === -units(100) && paid[4] === units(900) && paid.slice(0, 4).every((p, i) => p >= expected[i]), 'nobody paid more than their cap and the payee got 900');
say(paid.reduce((a, b) => a + b, 0n) === 0n, 'every cent is accounted for');
say((await Promise.all([ana, ben, cleo, dan].map(feesOf))).every((x, i) => x === xlmBefore[i]), 'the four people paid no network fee');
await refused('settling again', 103, () => settle([A, B, C, D]));

// Too early: this plan gives people an hour to join before anyone can settle.
const patient = await onlyif.openPlan({ contract, token, title: 'No rush', organiser, payee: payee.publicKey(), goal: units(100), settleFrom: deadline - 60, deadline });
const eager = onlyif.settlement({ contract, id: patient.id, payer: organiser, slips: [
  await onlyif.signPledge({ contract, token, id: patient.id, cap: units(100), signer: dan, until })] });
await refused('settling before the plan’s start time', 113, () => onlyif.send(eager));
try { await sendAnyway(eager, organiser); say(false, 'should have failed on the ledger'); }
catch (e) { say(e.detail === 'FAILED', 'sent anyway, it fails on the ledger', e.hash ? link(e.hash) : e.message); }

const second = (await open('Withdrawal check')).id;
const again = (signer, cap, more) => onlyif.signPledge({ contract, token, id: second, cap: units(cap), signer, until, ...more });
const [a2, b2] = [await again(ana, 500), await again(ben, 500)];
const gone = await onlyif.withdraw({ contract, id: second, signer: ben });
await refused('a pledge its signer withdrew', 110, () => onlyif.settle({ contract, id: second, slips: [a2, b2], payer: organiser }));
console.log(`     withdrawn in ${link(gone.hash)}`);

// The last case has to fail on the ledger itself, not in a check beforehand:
// everything is in order when the transaction is built, then Ben spends his money.
const third = (await open('Last-minute surprise')).id;
const last = (signer, cap) => onlyif.signPledge({ contract, token, id: third, cap: units(cap), signer, until });
const group = { contract, id: third, payer: organiser, slips: [await last(ana, 500), await last(ben, 600)] };
const tx = await onlyif.prepare(onlyif.settlement(group));
await onlyif.transfer({ token, from: ben, to: payee.publicKey(), amount: await money(ben) - units(10) });
const anaBefore = await money(ana);
try { say(false, 'should have failed', link((await onlyif.submit(tx)).hash)); }
catch (e) {
  say(e.detail === 'FAILED' && (await money(ana)) === anaBefore, 'Ben spent his money after signing: the transaction failed on the ledger and Ana kept hers', link(e.hash));
}

console.log(failed ? `\n${failed} checks FAILED` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
