// Puts new copies of the contracts on testnet and points the website at them.
// Run: npm run deploy
import { writeFile } from 'node:fs/promises';
import { accounts, deploy, deployEuro, link } from './lib.mjs';

const [payer, issuer] = await accounts(2);
const [{ contract, upload, create }, euro] = await Promise.all([deploy(payer), deployEuro(issuer)]);
await writeFile(new URL('../src/config.js', import.meta.url), `// Written by scripts/deploy.mjs.
export const CONTRACT = '${contract}';
/** Test euros, and the contract that gives them out. */
export const EURO = '${euro.token}';
export const EURO_TAP = '${euro.tap}';
`);
console.log(`contract ${contract}\nuploaded ${link(upload)}\ncreated  ${link(create)}\ntest euro ${euro.token}\ntap       ${euro.tap}`);
