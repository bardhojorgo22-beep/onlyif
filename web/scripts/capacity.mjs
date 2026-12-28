// How many people fit in one settlement? Shows what it costs as the group grows,
// then settles the biggest group the network accepts.   Run: npm run capacity
import { accounts, crowd, deploy, link, xlm } from './lib.mjs';
import * as onlyif from '../src/onlyif.js';

const [organiser, payee] = await accounts(2);
const contract = process.argv[2] ?? (await deploy(organiser)).contract;
const { keys: all } = await crowd(organiser, 100, '20');
const deadline = Math.floor(Date.now() / 1000) + 1800;
const until = await onlyif.ledgerAt(deadline);
const { id } = await onlyif.openPlan({ contract, title: 'How many fit', organiser, payee: payee.publicKey(), goal: xlm(10), deadline });
const slips = await Promise.all(all.map((signer) => onlyif.signPledge({ contract, token: onlyif.XLM, id, cap: xlm(12), signer, until })));

const attempt = async (n) => {
  try {
    const tx = await onlyif.prepare(onlyif.settlement({ contract, id, slips: slips.slice(0, n), payer: organiser }));
    const data = tx.toEnvelope().value.tx.ext.value.resources;
    return { n, tx, note: `${data.instructions} instructions, ${data.footprint.readWrite.length} entries written, ${tx.toXdr().length * 3 / 4 | 0} bytes, fee ${Number(tx.fee) / 1e7} XLM` };
  } catch (e) { return { n, note: (e.detail ?? e.message).split('\n')[0].slice(0, 160) }; }
};
for (const n of [10, 25, 50, 75]) {
  const r = await attempt(n);
  console.log(String(n).padStart(4), r.tx ? 'fits   ' : 'refused', r.note);
}
// Simulation doesn't apply every network limit, so the top end is really sent.
for (const n of [46, 44, 43, 42, 41, 40, 38, 36]) {
  const r = await attempt(n);
  try {
    if (!r.tx) throw new Error(r.note);
    const done = await onlyif.submit(r.tx);
    console.log(`\n${n} people settled in one transaction: ${link(done.hash)}\n  ${r.note}`);
    break;
  } catch (e) { console.log(String(n).padStart(4), 'refused', (e.detail ?? e.message).slice(0, 120), e.hash ? link(e.hash) : ''); }
}
