// Puts a new copy of the contract on testnet and points the website at it.
// Run: npm run deploy
import { writeFile } from 'node:fs/promises';
import { accounts, deploy, link } from './lib.mjs';

const [payer] = await accounts(1);
const { contract, upload, create } = await deploy(payer);
await writeFile(new URL('../src/config.js', import.meta.url),
  `// Written by scripts/deploy.mjs.\nexport const CONTRACT = '${contract}';\n`);
console.log(`contract ${contract}\nuploaded ${link(upload)}\ncreated  ${link(create)}`);
