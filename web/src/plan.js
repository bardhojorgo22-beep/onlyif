// Real plans: one person starts it, others join from the link. There is no
// server. Signed pledges travel on the plan's board inside the contract.
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { fund, giveEuros } from './accounts.js';
import { building, flatsFor } from './building.js';
import { CONTRACT as contract, EURO as token } from './config.js';
import { balanceOf, crew, settleBest } from './crew.js';
import { findGroup } from './group.js';
import * as onlyif from './onlyif.js';
import { h, money, parseMoney, terms, txLink, whyOut } from './ui.js';
import { connectWallet } from './wallet.js';

const POLL_MS = 6000;
/** Enough XLM to exist on Stellar and pay fees for a while. */
const FEES = 50_000_000n;

/** This browser's testnet account. Made on first use and kept in the browser. */
function myKey() {
  const saved = localStorage.getItem('onlyif-key');
  if (saved) return Keypair.fromSecret(saved);
  const key = Keypair.random();
  localStorage.setItem('onlyif-key', key.secret());
  return key;
}
const eurosOf = (who) => balanceOf(onlyif, token, who);

/** Makes sure this account exists and has at least `euros`. */
async function ready(key, euros = 0n, payer = key) {
  const who = key.publicKey();
  const [xlm, has] = await Promise.all([onlyif.getMoney(onlyif.XLM, who).catch(() => 0n), eurosOf(who)]);
  if (xlm < FEES) await fund(key);
  if (has < euros) await giveEuros([key], payer);
}

const submitForm = (form, busy, run) => {
  const status = h('div', { class: 'status', role: 'status' });
  form.append(status);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    status.replaceChildren(h('p', { class: 'busy' }, busy));
    try {
      await run((text) => status.replaceChildren(h('p', { class: 'busy' }, text)));
      status.replaceChildren();
    } catch (e) {
      console.error(e);
      status.replaceChildren(h('p', { class: 'bad' }, e.message));
    }
    button.disabled = false;
  });
  return form;
};
const need = (ok, message) => { if (!ok) throw new Error(message); };

async function testPayee() {
  const key = await fund(Keypair.random());
  await giveEuros([key]);
  return key.publicKey();
}

// ---- starting one ----------------------------------------------------------

export function newPlan() {
  const title = h('input', { id: 'title', maxlength: 60, required: true, placeholder: 'New boiler for the building' });
  const goal = h('input', { id: 'goal', inputmode: 'decimal', required: true, placeholder: '900' });
  const payee = h('input', { id: 'payee', placeholder: 'G… (leave empty for a new test account)', autocomplete: 'off', spellcheck: 'false' });
  const within = h('select', { id: 'time' }, h('option', { value: 600 }, 'ten minutes'), h('option', { value: 3600, selected: true }, 'an hour'), h('option', { value: 86400 }, 'a day'), h('option', { value: 604800 }, 'a week'));
  const from = h('select', { id: 'from' }, h('option', { value: '2min' }, 'after two minutes, so others can join'), h('option', { value: 'half' }, 'after half of that time'), h('option', { value: 'now' }, 'as soon as it fits together'));
  const form = h('form', { class: 'form' },
    h('label', { for: 'title' }, 'What is it for?'), title,
    h('label', { for: 'goal' }, 'What does it cost, in test euros?'), goal,
    h('label', { for: 'payee' }, 'Who gets paid?'), payee,
    h('label', { for: 'time' }, 'It has to come together within'), within,
    h('label', { for: 'from' }, 'It can be settled'), from,
    h('button', { type: 'submit', class: 'main' }, 'Start the plan'));
  submitForm(form, 'Starting…', async (say) => {
    const amount = parseMoney(goal.value);
    need(title.value.trim(), 'Give the plan a name.');
    need(amount > 0n, 'Write the cost as a number, like 900 or 12.50.');
    const to = payee.value.trim();
    need(!to || StrKey.isValidEd25519PublicKey(to), 'That isn’t a Stellar address. It should start with G.');
    if (to) {
      await onlyif.getMoney(token, to).catch(() => {
        throw new Error('That account can’t receive test euros yet. Leave this empty to use a new one.');
      });
    }
    const key = myKey();
    say('Getting test money…');
    const [receiver] = await Promise.all([to || testPayee(), ready(key)]);
    say('Writing the plan on the ledger…');
    const now = Math.floor(Date.now() / 1000);
    const length = Number(within.value);
    const opened = await onlyif.openPlan({
      contract, token, title: title.value.trim(), organiser: key, payee: receiver, goal: amount,
      settleFrom: { now: 0, '2min': now + 120, half: now + length / 2 }[from.value],
      deadline: now + length,
    });
    location.hash = `#/plan/${opened.id}`;
  });
  return { el: h('div', { class: 'page' },
    h('h1', {}, 'Start a plan'),
    h('p', { class: 'lead' }, 'Say what it costs, then send the link round. Everyone adds what they’d pay and on what conditions.'),
    form,
    h('p', { class: 'small' }, 'Test network only. Your browser makes a test account for you and keeps its key on this device.')) };
}

const accountLink = (who) => h('a', { class: 'address', href: `https://stellar.expert/explorer/testnet/account/${who}`, target: '_blank', rel: 'noopener' }, who);
const time = (unix) => new Date(unix * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// ---- one plan --------------------------------------------------------------

export function planPage(id) {
  const el = h('div', { class: 'stage' }, h('p', { class: 'busy' }, 'Opening the plan…'));
  let timer;
  let gone = false;
  run(el, id, () => gone, (t) => { timer = t; }).catch((e) => {
    console.error(e);
    el.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'This plan won’t open'), h('p', {}, e.message), h('a', { class: 'button', href: '#/new' }, 'Start a new one')));
  });
  return { el, leave() { gone = true; clearTimeout(timer); } };
}

async function run(el, id, isGone, setTimer) {
  const plan = await onlyif.getPlan(contract, id);
  if (plan.token !== token) throw new Error('This plan uses a currency this site doesn’t know.');
  // This browser's own account pays the fees. It also signs, unless a wallet does.
  const key = myKey();
  let signer = key;
  let me = key.publicKey();
  const deadline = Number(plan.deadline);
  const settleFrom = Number(plan.settle_from);
  const clock = () => Date.now() / 1000;
  const names = new Map();
  const nameOf = (who) => names.get(who) ?? `${who.slice(0, 4)}…${who.slice(-4)}`;
  let block = building(6);
  let size = 6;
  const summary = h('section', { class: 'step', 'aria-live': 'polite' });
  const mineBox = h('section', { class: 'step' });
  const head = h('section', { class: 'step' },
    h('h1', {}, plan.title),
    h('p', { class: 'lead' }, `${money(plan.goal)}, shared by whoever joins. Nobody pays until everyone’s conditions are met.`),
    h('p', {}, `Open until ${time(deadline)}.`),
    h('p', { class: 'small' }, 'The money goes to ', accountLink(plan.payee), '. Check that it’s who you expect: anyone can write any title.'),
    share());
  const steps = h('div', { class: 'steps' }, head, summary, mineBox);
  el.replaceChildren(block.el, steps);

  function share() {
    const button = h('button', { onclick: async () => {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: plan.title, url: location.href }).catch(() => {});
      } else {
        await navigator.clipboard.writeText(location.href);
        button.textContent = 'Link copied';
        setTimeout(() => { button.textContent = 'Copy the link'; }, 2000);
      }
    } }, 'Copy the link');
    return button;
  }

  // The organiser can take a pledge off the board, but its signature still works.
  // So this browser remembers what it signed, until that is withdrawn.
  const signedKey = () => `onlyif-signed:${id}:${me}`;
  const hasSigned = () => localStorage.getItem(signedKey()) !== null;

  const crewOf = crew(onlyif, { contract, token, id });
  async function load(options) {
    const now = await crewOf(options);
    now.people.forEach((p) => names.set(p.who, p.name));
    return now;
  }

  let shown = '';
  async function refresh() {
    const receipt = await onlyif.getReceipt({ contract, token, id });
    const { people, junk, problems, able } = await load();
    if (isGone()) return;
    const result = findGroup(plan.goal, able, onlyif.MAX_GROUP);
    const wanted = Math.max(6, people.length + (people.length % 2));
    if (wanted !== size) { size = wanted; const next = building(size); block.el.replaceWith(next.el); block = next; }

    const state = JSON.stringify([people.map((p) => p.slip), problems, junk.length, receipt?.hash, clock() >= deadline, clock() >= settleFrom]);
    if (state === shown) return;
    shown = state;

    if (receipt) return showPaid(receipt, people);
    const flats = flatsFor(people, result, nameOf);
    people.forEach((p, i) => { if (problems[i]) flats[i] = { ...flats[i], state: 'shut' }; });
    block.update(flats, { text: result.ready ? 'Everyone’s conditions hold' : people.length ? 'Not yet' : 'Nobody has joined yet' });
    if (clock() >= deadline) {
      summary.replaceChildren(h('h2', {}, 'Time ran out'), h('p', {}, 'It didn’t come together, so nobody paid anything.'));
      mineBox.replaceChildren();
      return;
    }
    showState(people, junk, problems, result);
    showMine(people);
  }

  function showPaid(receipt, people) {
    const paid = [...receipt.paid].map(([who, share], i) => ({ name: nameOf(who), state: 'paid', paid: share, order: i }));
    // Without the transaction's details, don't claim that anyone did or didn't pay.
    const left = people.filter((p) => !receipt.paid.has(p.who))
      .map((p) => (paid.length ? { name: nameOf(p.who), state: 'shut', note: 'not charged' } : { name: nameOf(p.who), state: 'open', note: 'signed' }));
    block.update([...paid, ...left], { paid: true, text: 'Paid' });
    summary.replaceChildren(
      h('h2', {}, 'Paid, all at once'),
      paid.length ? h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Who'), h('th', {}, 'Paid'))),
        h('tbody', {}, paid.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.name), h('td', {}, money(p.paid)))))) : '',
      h('p', {}, receipt.hash ? txLink(receipt.hash) : `Settled in ledger ${receipt.ledger}.`));
    mineBox.replaceChildren();
  }

  /** The organiser's way to clear entries off the board. */
  function removeButton(who, label) {
    if (plan.organiser !== key.publicKey()) return null;
    const button = h('button', { class: 'plain', onclick: async () => {
      button.disabled = true;
      button.textContent = 'Removing…';
      try {
        await onlyif.remove({ contract, id, who, organiser: key });
        shown = '';
        await refresh();
      } catch (e) {
        console.error(e);
        button.disabled = false;
        button.textContent = `${label} (that didn’t work, try again)`;
      }
    } }, label);
    return button;
  }

  function showState(people, junk, problems, result) {
    const status = h('div', { class: 'status', role: 'status' });
    const settle = h('button', { class: 'main', onclick: async () => {
      settle.disabled = true;
      status.replaceChildren(h('p', { class: 'busy' }, 'Checking everyone once more…'));
      try {
        await ready(key);
        const { able } = await load({ checkAll: true });
        status.replaceChildren(h('p', { class: 'busy' }, 'Settling for everyone…'));
        await settleBest(onlyif, { contract, id, payer: key, goal: plan.goal, able });
      } catch (e) {
        console.error(e);
        settle.disabled = false;
        // Error 103: someone else settled it a moment earlier, so show that.
        if (e.code !== 103) {
          status.replaceChildren(h('p', { class: 'bad' }, e.unknown ? `${e.message} This page keeps checking.` : `${e.message} Nobody was charged.`));
          return;
        }
      }
      shown = '';
      await refresh().catch(console.error);
    } }, 'Settle for everyone');

    summary.replaceChildren(...[!people.length ? [h('h2', {}, 'Be the first to sign'), h('p', {}, 'Then send the link to the others.')] : [
      h('h2', {}, result.ready ? `${result.group.length === 1 ? 'One person can' : `These ${result.group.length} people can`} go ahead` : 'It doesn’t fit together yet'),
      h('ul', { class: 'terms' }, people.map((p, i) => h('li', {}, h('strong', {}, nameOf(p.who)), ` ${terms(p, nameOf)}`, problems[i] ? h('em', {}, ` (${problems[i]})`) : '', ' ', p.who !== me && removeButton([p.who], 'Remove')))),
      result.ready
        ? [h('p', {}, `Everyone’s conditions hold. ${result.shares[0] === result.shares.at(-1) ? `Each pays ${money(result.shares[0])}.` : `Shares run from ${money(result.shares[0])} to ${money(result.shares.at(-1))}.`} ${clock() < settleFrom ? '' : 'Anyone can press this.'}`),
          result.extra > 0 && h('p', { class: 'small' }, `One Stellar transaction has room for ${onlyif.MAX_GROUP} people, so ${result.extra} with the lowest limits won’t be charged.`),
          result.tooMany ? h('p', { class: 'bad' }, `More than ${onlyif.MAX_GROUP} people don’t fit in one Stellar transaction, so this group is too large to settle.`)
            : clock() < settleFrom ? h('p', {}, h('strong', {}, `It can be settled from ${time(settleFrom)}.`), ' Until then more people can join, and that can only lower the price for the rest.')
              : settle, status]
        : [h('ol', { class: 'chain' }, result.out.map((o) => h('li', {}, whyOut(o, nameOf)))),
          !result.out.length && h('p', {}, `Everyone’s conditions hold, but it’s ${money(result.short)} short.`)],
    ], junk.length && h('p', { class: 'small' }, `${junk.length === 1 ? 'One entry on the board isn’t a valid pledge and is' : `${junk.length} entries on the board aren’t valid pledges and are`} ignored. `, removeButton(junk, 'Clear them off'))].flat(2).filter(Boolean));
  }

  let editing = false;
  function showMine(people) {
    if (editing) return;
    const old = people.find((p) => p.who === me);
    const others = people.filter((p) => p.who !== me);
    const name = h('input', { id: 'name', maxlength: 24, required: true, autocomplete: 'given-name', value: names.get(me) ?? localStorage.getItem('onlyif-name') ?? '' });
    const cap = h('input', { id: 'cap', inputmode: 'decimal', required: true, value: old ? String(Number(old.cap) / 1e7) : '' });
    const min = h('input', { id: 'min', type: 'number', min: 1, max: onlyif.MAX_GROUP, value: old?.minPeople ?? 1 });
    const boxes = others.slice(0, 20).map((p) => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: p.who, checked: old?.needs.includes(p.who) }), nameOf(p.who)));
    const form = h('form', { class: 'form', oninput: () => { editing = true; } },
      h('label', { for: 'name' }, 'Your name'), name,
      h('label', { for: 'cap' }, 'I’m in for up to, in test euros'), cap,
      h('label', { for: 'min' }, 'only if this many people join, me included'), min,
      boxes.length ? h('fieldset', {}, h('legend', {}, 'and only if they’re in'), boxes) : '',
      h('button', { type: 'submit', class: 'main' }, old ? 'Replace my pledge' : 'Sign my pledge'));
    submitForm(form, 'Signing…', async (say) => {
      const amount = parseMoney(cap.value);
      const needs = boxes.map((b) => b.firstChild).filter((c) => c.checked).map((c) => c.value);
      need(name.value.trim(), 'Add your name so the others know who you are.');
      need(amount > 0n, 'Write the amount as a number, like 150 or 12.50.');
      need(needs.length <= 5, 'You can name up to five people.');
      const inWallet = signer === key ? '' : ' Approve it in your wallet.';
      say(`Getting your test account ready…${inWallet}`);
      if (signer !== key) await ready(key);
      await ready(signer, amount, key);
      need(await eurosOf(me) >= amount, 'Test accounts get up to €1,000, so sign for less than that.');
      // An older signature would still work next to a new one, so cancel it first.
      // A wallet may have signed in another browser, so there it always does.
      if (old || hasSigned() || signer !== key) {
        say(`Cancelling any older pledge…${inWallet}`);
        await onlyif.withdraw({ contract, id, signer, payer: key });
        localStorage.removeItem(signedKey());
      }
      say(`Signing your pledge…${inWallet}`);
      const pledge = await onlyif.signPledge({
        contract, token: plan.token, id, signer, cap: amount, minPeople: Number(min.value) || 1, needs,
        round: await onlyif.getRound(contract, id, me), until: await onlyif.ledgerAt(deadline),
      });
      localStorage.setItem(signedKey(), '1');
      say(`Putting it on the board…${inWallet}`);
      await onlyif.post({ contract, id, signer, payer: key, text: JSON.stringify({ name: name.value.trim(), pledge }) });
      localStorage.setItem('onlyif-name', name.value.trim());
      editing = false;
      shown = '';
      await refresh();
    });
    const loose = !old && hasSigned();
    const leave = (old || loose) && h('button', { onclick: async () => {
      leave.disabled = true;
      leave.textContent = 'Withdrawing…';
      try {
        await onlyif.withdraw({ contract, id, signer, payer: key });
        localStorage.removeItem(signedKey());
        editing = false;
        shown = '';
        await refresh();
      } catch (e) {
        console.error(e);
        leave.disabled = false;
        leave.textContent = 'Withdraw';
        leave.after(h('p', { class: 'bad', role: 'alert' }, `You’re still in: that didn’t work. ${e.message}`));
      }
    } }, 'Withdraw');
    mineBox.replaceChildren(...[
      h('h2', {}, old ? 'You’re in' : 'Add your pledge'),
      loose && h('p', { class: 'refusal' }, h('strong', {}, 'You signed before, and that still counts.'), ' Your pledge isn’t on the board any more, but someone who kept a copy could use it. Withdraw to cancel it, or sign again to replace it.'),
      h('p', {}, old ? 'Your money is still in your account. You can change your mind until it’s settled.' : 'You sign what you’d agree to. Your money stays in your account until everything fits.'),
      form, leave && h('p', { class: 'after' }, leave), walletChoice()].filter(Boolean));
  }

  /** Lets people sign with their own wallet. Without one, everything still works. */
  function walletChoice() {
    const status = h('span', { role: 'status' });
    const use = (next) => {
      signer = next;
      me = next.publicKey();
      editing = false;
      shown = '';
      return refresh();
    };
    if (signer !== key) {
      return h('p', { class: 'small' }, `Signing with your wallet, ${me.slice(0, 4)}…${me.slice(-4)}. This browser’s test account pays the fees. `,
        h('button', { type: 'button', class: 'plain', onclick: () => use(key).catch(console.error) }, 'Stop using the wallet'));
    }
    const button = h('button', { type: 'button', class: 'plain', onclick: async () => {
      button.disabled = true;
      status.textContent = ' Asking your wallet…';
      try {
        await use(await connectWallet());
      } catch (e) {
        status.textContent = ` ${e.message}`;
        button.disabled = false;
      }
    } }, 'Sign with Freighter instead');
    return h('p', { class: 'small' }, 'You’re signing with a test account that this browser keeps. ', button, status);
  }

  const tick = async () => {
    await refresh().catch((e) => console.warn('Could not refresh', e));
    if (!isGone()) setTimer(setTimeout(tick, document.hidden ? POLL_MS * 5 : POLL_MS));
  };
  await tick();
}
