// The form that starts a real plan.
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { fund, giveEuros } from './accounts.js';
import { CONTRACT as contract, EURO as token } from './config.js';
import { myKey, ready } from './me.js';
import * as onlyif from './onlyif.js';
import { h, money, need, parseMoney, submitForm } from './ui.js';

const EURO = 10_000_000n;

/** Starting points. Everything can still be changed. Times are in seconds. */
const TEMPLATES = {
  'Building repair': { title: 'Lift repair', goal: '900', within: 604800, from: 'half' },
  'Pitch booking': { title: 'Football pitch on Friday', goal: '80', within: 86400, from: '2min' },
  'Group order': { title: 'Coffee beans, minimum order', goal: '250', within: 86400, from: 'half' },
};

async function testPayee() {
  const key = await fund(Keypair.random());
  await giveEuros([key]);
  return key.publicKey();
}

export function newPlan() {
  const title = h('input', { id: 'title', maxlength: 60, required: true, placeholder: 'New boiler for the building' });
  const goal = h('input', { id: 'goal', inputmode: 'decimal', required: true, placeholder: '900' });
  const reads = h('p', { class: 'small', role: 'status' });
  const readBack = () => {
    const amount = parseMoney(goal.value);
    reads.textContent = amount ? `That’s ${money(amount)}.` : '';
  };
  goal.addEventListener('input', readBack);
  const payee = h('input', { id: 'payee', placeholder: 'G…', 'aria-describedby': 'payee-help', autocomplete: 'off', spellcheck: 'false' });
  const within = h('select', { id: 'time' }, h('option', { value: 600 }, 'ten minutes'), h('option', { value: 3600, selected: true }, 'an hour'), h('option', { value: 86400 }, 'a day'), h('option', { value: 604800 }, 'a week'));
  const from = h('select', { id: 'from' }, h('option', { value: '2min' }, 'after two minutes, so others can join'), h('option', { value: 'half' }, 'after half of that time'), h('option', { value: 'now' }, 'as soon as it fits together'));
  const templates = h('div', { class: 'templates', role: 'group', 'aria-labelledby': 'templates' },
    h('p', { id: 'templates' }, 'Start from an example, or fill it in yourself:'),
    Object.entries(TEMPLATES).map(([name, t]) => h('button', { type: 'button', onclick: () => {
      title.value = t.title;
      goal.value = t.goal;
      within.value = t.within;
      from.value = t.from;
      readBack();
    } }, name)));
  const form = h('form', { class: 'form' },
    h('label', { for: 'title' }, 'What is it for?'), title,
    h('label', { for: 'goal' }, 'What does it cost, in test euros?'), goal, reads,
    h('label', { for: 'payee' }, 'Stellar address of whoever gets paid (optional)'), payee,
    h('p', { class: 'small', id: 'payee-help' }, 'Leave it empty to try it out. The site then makes a test account that receives the money.'),
    h('label', { for: 'time' }, 'It has to come together within'), within,
    h('label', { for: 'from' }, 'It can be settled'), from,
    h('button', { type: 'submit', class: 'main' }, 'Start the plan'));
  submitForm(form, 'Starting…', async (say) => {
    const amount = parseMoney(goal.value);
    need(title.value.trim(), 'Give the plan a name.');
    need(amount !== null, 'Write the cost as a number, like 900 or 12.50.');
    need(amount >= EURO, 'The cost has to be at least €1.');
    const to = payee.value.trim();
    need(!to || StrKey.isValidEd25519PublicKey(to), 'That isn’t a Stellar address. It should start with G.');
    if (to) {
      await onlyif.getMoney(token, to).catch(() => {
        throw new Error('That account can’t receive test euros yet. Leave this empty to use a new one.');
      });
    }
    const key = myKey();
    say('Getting test money, about 10 seconds…');
    const [receiver] = await Promise.all([to || testPayee(), ready(key)]);
    say('Saving the plan on Stellar…');
    await onlyif.latestLedger();
    const now = Math.floor(onlyif.now());
    const length = Number(within.value);
    const opened = await onlyif.openPlan({
      contract, token, title: title.value.trim(), organiser: key, payee: receiver, goal: amount,
      settleFrom: { now: 0, '2min': now + 120, half: now + length / 2 }[from.value],
      deadline: now + length,
    });
    // Someone who has gone elsewhere in the meantime stays where they are.
    if (form.isConnected) location.hash = `#/plan/${opened.id}`;
  });
  return { el: h('div', { class: 'page' },
    h('h1', {}, 'Start a plan'),
    h('p', { class: 'lead' }, 'Say what it costs, then send the link round. Everyone adds what they’d pay and on what conditions.'),
    templates,
    form,
    h('p', { class: 'small' }, 'Test network only. Your browser makes a test account for you and keeps its key on this device.')) };
}
