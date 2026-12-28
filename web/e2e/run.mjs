// Clicks through the whole site in real browsers, on testnet.
// Run: npx playwright install && npm run browser
// Options: BASE=<address> (default: starts its own copy), and browser names as
// arguments (default: chromium firefox webkit).
import assert from 'node:assert/strict';
import * as playwright from 'playwright';
import { Keypair } from '@stellar/stellar-sdk';
import { preview } from 'vite';
import { CONTRACT as contract, EURO as token } from '../src/config.js';
import { getBoard, getMoney, readPledge, settle, transfer } from '../src/onlyif.js';

const SLOW = { timeout: 90_000 };
const SIZES = { phone: { width: 320, height: 640 }, computer: { width: 1440, height: 900 } };
const engines = process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'firefox', 'webkit'];
const own = process.env.BASE ? null : await preview({ preview: { port: 4395 } });
const base = process.env.BASE ?? 'http://localhost:4395';

/** Opens a page that fails the test on any script error. */
async function visit(browser, size, path = '/', clock = 0) {
  const context = await browser.newContext({ viewport: SIZES[size] });
  if (clock) await context.addInitScript((off) => { const real = Date.now; Date.now = () => real() + off; }, clock);
  const page = await context.newPage();
  page.errors = [];
  browser.pages.push(page);
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base + path);
  return page;
}
const sees = (page, text) => page.getByText(text).first().waitFor(SLOW);
const press = (page, name) => page.getByRole('button', { name }).click(SLOW);

async function guidedDemo(browser, size) {
  const page = await visit(browser, size);
  await press(page, 'Bring in the neighbours');
  await press(page, 'Try to charge them anyway');
  await sees(page, 'Contract error 107');
  await press(page, 'Add my signature');
  await press(page, 'Sign my pledge');
  await press(page, 'Charge everyone now');
  await sees(page, '+€900');
  for (const [trick, answer] of [
    ['Ben spends his money', 'The whole transaction failed.'],
    ['Someone raises Dan', 'The signature doesn’t match'],
    ['Eva changes her mind', 'Contract error 110'],
  ]) {
    await press(page, new RegExp(trick));
    await sees(page, answer);
  }
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(sideways <= 0, `scrolls sideways by ${sideways}px`);
  assert.deepEqual(page.errors, []);
}

const keyOf = async (page) => Keypair.fromSecret(await page.evaluate(() => localStorage.getItem('onlyif-key')));

async function startPlan(browser, goal) {
  const ana = await visit(browser, 'computer', '/#/new');
  await press(ana, 'Pitch booking');
  assert.equal(await ana.inputValue('#goal'), '80');
  assert.equal(await ana.inputValue('#time'), '86400');
  await ana.fill('#goal', goal);
  await ana.selectOption('#from', 'now');
  await press(ana, 'Start the plan');
  await sees(ana, 'Be the first to sign');
  const ben = await visit(browser, 'phone', `/${new URL(ana.url()).hash}`);
  await sees(ben, 'Be the first to sign');
  return [ana, ben];
}

async function sign(page, name, cap, min) {
  await page.fill('#name', name);
  await page.fill('#cap', cap);
  await page.fill('#min', min);
  await press(page, 'Sign my pledge');
  await sees(page, 'You’re in');
}

async function planWithTwoPeople(browser) {
  const [ana, ben] = await startPlan(browser, '90');
  // Ben is already typing when Ana joins. He keeps his text and can still name her.
  await ben.fill('#name', 'Benny');
  await sign(ana, 'Ana', '60', '2');
  await sees(ben, 'Ana wants 2 people');
  await sees(ben, 'One more person, for €30 or more.');
  await ben.getByLabel('Ana', { exact: true }).check(SLOW);
  assert.equal(await ben.inputValue('#name'), 'Benny');

  // Replacing takes a while. The page must not offer a fresh form halfway.
  await ana.getByText('Change my pledge').click();
  const button = ana.locator('button[type=submit]');
  await button.click();
  while (await button.isDisabled()) {
    assert.notEqual(await button.textContent(), 'Sign my pledge');
    await ana.waitForTimeout(200);
  }
  assert.equal(await button.textContent(), 'Replace my pledge');
  // Ana was off the board for a moment. Ben's condition about her has to survive that.
  assert.ok(await ben.getByLabel('Ana', { exact: true }).isChecked());
  await sign(ben, 'Ben', '50', '1');
  await sees(ben, 'You said up to €50, only if Ana is in.');
  await press(ben, 'Charge everyone now');
  await sees(ben, 'Paid, all at once');
  await sees(ana, 'Paid, all at once');
  assert.match(await ana.locator('table').innerText(), /€45[\s\S]*€45/);
  assert.deepEqual([...ana.errors, ...ben.errors], []);
}

/**
 * Taking a pledge off the board doesn't cancel it. If its owner signs again, for
 * less, a copy of the first one must be worthless.
 */
async function removedPledge(browser) {
  const [ana, ben] = await startPlan(browser, '150');
  await sign(ben, 'Ben', '200', '1');
  const id = new URL(ana.url()).hash.split('/').pop();
  const [{ text }] = await getBoard(contract, id);
  const copy = readPledge(JSON.parse(text).pledge);
  await press(ana, 'Remove');
  await sees(ben, 'You signed before, and that still counts.');
  await sign(ben, 'Ben', '50', '1');
  await sees(ben, 'up to €50');
  const organiser = await keyOf(ana);
  await assert.rejects(settle({ contract, id, slips: [copy], payer: organiser }), { code: 110 });
  assert.deepEqual([...ana.errors, ...ben.errors], []);
}

/**
 * Cleo's money is gone just before Ben presses the button. He and Ana could cover
 * for her, but they have to see that first. Cleo's clock is two minutes slow.
 */
async function sharesGoUp(browser) {
  const [ana, ben] = await startPlan(browser, '90');
  const cleo = await visit(browser, 'phone', `/${new URL(ana.url()).hash}`, -120_000);
  await Promise.all([sign(ana, 'Ana', '60', '1'), sign(ben, 'Ben', '50', '1'), sign(cleo, 'Cleo', '40', '1')]);
  await sees(ben, 'Each pays €30.');
  const from = await keyOf(cleo);
  await transfer({ token, from, to: (await keyOf(ana)).publicKey(), amount: await getMoney(token, from.publicKey()) });
  await press(ben, 'Charge everyone now');
  await sees(ben, 'Nobody was charged.');
  await sees(ben, 'Each pays €45.');
  await press(ben, 'Charge everyone now');
  await sees(ben, 'Paid, all at once');
  assert.deepEqual([...ana.errors, ...ben.errors, ...cleo.errors], []);
}

let failed = 0;
async function check(pages, name, run) {
  const start = Date.now();
  try {
    await run();
    console.log(`ok   ${name} (${Math.round((Date.now() - start) / 1000)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
    for (const page of pages) {
      const seen = await page.locator('.status:visible, .bad:visible, button.busy').allInnerTexts().catch(() => []);
      if (seen.length) console.log(`     on screen: ${seen.join(' | ')}`);
    }
  }
}
// One browser at a time: the public test network limits how fast we may ask.
for (const engine of engines) {
  const browser = await playwright[engine].launch();
  browser.pages = [];
  await Promise.all([
    check(browser.pages, `${engine}: guided demo and three cheats, 320 px wide`, () => guidedDemo(browser, 'phone')),
    check(browser.pages, `${engine}: guided demo and three cheats, 1440 px wide`, () => guidedDemo(browser, 'computer')),
    check(browser.pages, `${engine}: two people share a plan`, () => planWithTwoPeople(browser)),
    check(browser.pages, `${engine}: a removed pledge can't be used after signing again`, () => removedPledge(browser)),
    check(browser.pages, `${engine}: nobody pays more than they were shown`, () => sharesGoUp(browser)),
  ]);
  await browser.close();
}
await own?.close();
console.log(failed ? `${failed} failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
