// How many people fit in one settlement? Shows what it costs as the group grows,
// then settles the biggest group the network accepts.   Run: npm run capacity
import { accounts, crowd, deploy, giveEuros, link, units } from './lib.mjs';
import { EURO as token } from '../src/config.js';
import * as onlyif from '../src/onlyif.js';

const [organiser, payee] = await accounts(2);
const contract = process.argv[2] ?? (await deploy(organiser)).contract;
const all = await crowd(organiser, 50, '20');
const batches = Array.from({ length: 5 }, (_, i) => all.slice(i * 10, i * 10 + 10));
await Promise.all([...batches, [payee]].map(giveEuros));
const deadline = Math.floor(Date.now() / 1000) + 1800;
const until = await onlyif.ledgerAt(deadline);
const { id } = await onlyif.openPlan({ contract, token, title: 'How many fit', organiser, payee: payee.publicKey(), goal: units(10), deadline });
const slips = await Promise.all(all.map((signer) => onlyif.signPledge({ contract, token, id, cap: units(12), signer, until })));

const attempt = async (n) => {
  try {
    const tx = await onlyif.prepare(onlyif.settlement({ contract, id, slips: slips.slice(0, n), payer: organiser }));
    const data = tx.toEnvelope().value.tx.ext.value.resources;
    return { n, tx, note: `${data.instructions} instructions, ${data.footprint.readWrite.length} entries written, ${tx.toXdr().length * 3 / 4 | 0} bytes, fee at most ${Number(tx.fee) / 1e7} XLM` };
  } catch (e) { return { n, note: (e.detail ?? e.message).split('\n')[0].slice(0, 160) }; }
};
for (const n of [10, 20, 30, 40, 50]) {
  const r = await attempt(n);
  console.log(String(n).padStart(4), r.tx ? 'fits   ' : 'refused', r.note);
}
// Simulation doesn't apply every network limit, so the top end is really sent.
for (const n of [40, 36, 34, 33, 32, 31, 30, 28, 26]) {
  const r = await attempt(n);
  try {
    if (!r.tx) throw new Error(r.note);
    const done = await onlyif.submit(r.tx);
    console.log(`\n${n} people settled in one transaction: ${link(done.hash)}\n  ${r.note}`);
    break;
  } catch (e) { console.log(String(n).padStart(4), 'refused', (e.detail ?? e.message).slice(0, 120), e.hash ? link(e.hash) : ''); }
}
