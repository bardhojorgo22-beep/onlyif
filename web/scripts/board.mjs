// Fills a plan's board with junk, shows that the site's reader ignores it, and
// lets the organiser clear it.   Run: npm run board
import { randomBytes } from 'node:crypto';
import { accounts, crowd, deploy, giveEuros, link, units } from './lib.mjs';
import { EURO as token } from '../src/config.js';
import * as onlyif from '../src/onlyif.js';

const MAX_BOARD = 100;
const [organiser, ana, spammer] = await accounts(3);
const contract = process.argv[2] ?? (await deploy(organiser)).contract;
await giveEuros([ana]);
const crowds = await Promise.all([organiser, spammer].map((k) => crowd(k, MAX_BOARD / 2, '20')));
const spam = crowds.flat();
const deadline = Math.floor(Date.now() / 1000) + 1800;
const { id } = await onlyif.openPlan({ contract, token, title: 'Junk test', organiser, payee: ana.publicKey(), goal: units(10), deadline });
const pledge = await onlyif.signPledge({ contract, token, id, cap: units(10), signer: ana, until: await onlyif.ledgerAt(deadline) });
const anas = JSON.stringify({ name: 'Ana', pledge });

// The biggest junk allowed, and copies of Ana's real pledge under other names.
const texts = spam.map((_, i) => i % 10 === 0 ? anas : randomBytes(512).toString('hex').padEnd(1536, 'x'));
const post = (signer, text) => onlyif.post({ contract, id, signer, text, tries: 12 });
await post(ana, anas);
let next = 0;
let full = 0;
await Promise.all(Array.from({ length: 20 }, async () => {
  while (next < spam.length) {
    const i = next++;
    try { await post(spam[i], texts[i]); } catch (e) { if (e.code !== 111) throw e; full++; }
  }
}));
const look = async () => {
  const { sequence: ledger } = await onlyif.server.getLatestLedger();
  return onlyif.sortBoard(await onlyif.getBoard(contract, id), { contract, token, id, ledger });
};
const before = await look();
console.log(`board: ${before.pledges.length} real pledge (${before.pledges[0]?.name}), ${before.junk.length} junk, ${full} turned away because it was full`);
const gone = await onlyif.remove({ contract, id, who: before.junk, organiser });
const after = await look();
console.log(`cleared in one transaction: ${link(gone.hash)}\nboard: ${after.pledges.length} real pledge, ${after.junk.length} junk`);
const ok = before.pledges.length === 1 && before.junk.length === MAX_BOARD - 1 && full === 1 && after.pledges.length === 1 && after.junk.length === 0;
console.log(ok ? 'all checks passed' : 'FAILED');
process.exitCode = ok ? 0 : 1;
