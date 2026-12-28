// Real plans: one person starts it, others join from the link. There is no
// server. Signed pledges travel on the plan's board inside the contract.
import { building, flatsFor } from './building.js';
import { CONTRACT as contract, EURO as token } from './config.js';
import { pledgeChecker, settleBest } from './check.js';
import { costsMore, findGroup, unlock } from './group.js';
import * as onlyif from './onlyif.js';
import { myKey, ready } from './me.js';
import { pledgePanel } from './pledge.js';
import { explain, h, money, runWith, terms, txLink, whyOut } from './ui.js';

const POLL_MS = 6000;
const accountLink = (who, text = who) => h('a', { class: 'address', href: `https://stellar.expert/explorer/testnet/account/${who}`, target: '_blank', rel: 'noopener' }, text);
const time = (unix) => new Date(unix * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function planPage(id) {
  const el = h('div', { class: 'stage' }, h('p', { class: 'busy' }, 'Opening the plan…'));
  let timer;
  let gone = false;
  run(el, id, () => gone, (t) => { timer = t; }).catch((e) => {
    console.error(e);
    el.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'This plan won’t open'), h('p', {}, explain(e)),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => location.reload() }, 'Try again'), h('a', { class: 'button', href: '#/new' }, 'Start a new one'))));
  });
  return { el, leave() { gone = true; clearTimeout(timer); } };
}

async function run(el, id, isGone, setTimer) {
  const plan = await onlyif.getPlan(contract, id);
  if (plan.token !== token) throw new Error('This plan uses a currency this site doesn’t know.');
  const key = myKey();
  const deadline = Number(plan.deadline);
  const settleFrom = Number(plan.settle_from);
  const clock = onlyif.now;
  const names = new Map();
  const nameOf = (who) => names.get(who) ?? `${who.slice(0, 4)}…${who.slice(-4)}`;
  let block = building(6);
  let size = 6;
  const summary = h('section', { class: 'step', 'aria-live': 'polite' });
  const until = h('p', {}, `Open until ${time(deadline)}.`);
  const goesTo = h('p', { class: 'small' }, 'The money goes to ', accountLink(plan.payee), '. Check that it’s who you expect: anyone can write any title.');
  const shareBox = share();
  const head = h('section', { class: 'step' },
    h('h1', {}, plan.title),
    h('p', { class: 'lead' }, `${money(plan.goal)}, shared by whoever joins. Nobody pays until everyone’s conditions are met.`),
    until,
    goesTo,
    shareBox);

  function share() {
    const button = h('button', { onclick: async () => {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: plan.title, url: location.href }).catch(() => {});
      } else {
        try {
          await navigator.clipboard.writeText(location.href);
          button.textContent = 'Link copied';
          setTimeout(() => { button.textContent = 'Copy the link'; }, 2000);
        } catch {
          // Some in-app browsers don't allow copying.
          const link = h('input', { readonly: true, value: location.href, 'aria-label': 'Link to this plan' });
          button.replaceWith(h('div', { class: 'form' }, h('p', {}, 'Copy this link:'), link));
          link.select();
        }
      }
    } }, 'Copy the link');
    return h('div', {}, button);
  }

  const checker = pledgeChecker(onlyif, { contract, token, id });
  async function load(options) {
    const now = await checker.check(options);
    now.people.forEach((p) => names.set(p.who, p.name));
    return now;
  }

  // While something is going on, the page doesn't redraw by itself.
  let busy = 0;
  const during = (work) => async (...args) => {
    busy++;
    try { return await work(...args); } finally { busy--; }
  };
  const redraw = (text = '') => { notice = text; shown = ''; return refresh(true); };
  const mine = pledgePanel({ id, plan, key, nameOf, during, redraw });
  const steps = h('div', { class: 'steps' }, head, summary, mine.el);
  el.replaceChildren(block.el, steps);

  let shown = '';
  let notice = '';
  async function refresh(always = false) {
    if (busy && !always) return;
    const receipt = await onlyif.getReceipt({ contract, token, id });
    const { people, junk, problems, able } = await load();
    if (isGone() || (busy && !always)) return;
    const result = findGroup(plan.goal, able, onlyif.MAX_GROUP);
    const wanted = Math.max(6, people.length + (people.length % 2));
    if (wanted !== size) { size = wanted; const next = building(size); block.el.replaceWith(next.el); block = next; }

    const state = JSON.stringify([people.map((p) => p.slip), problems, junk.length, receipt?.hash, clock() >= deadline, clock() >= settleFrom]);
    if (state === shown) return;
    shown = state;
    if (!always) notice = '';

    if (receipt) return showPaid(receipt, people);
    const flats = flatsFor(people, result, nameOf);
    people.forEach((p, i) => { if (problems[i]) flats[i] = { ...flats[i], state: 'shut' }; });
    const over = clock() >= deadline;
    block.update(flats, { text: over ? 'Time ran out' : result.ready ? 'Everyone’s conditions hold' : people.length ? 'Not yet' : 'Nobody has joined yet' });
    if (over) {
      until.textContent = `Closed on ${time(deadline)}.`;
      summary.replaceChildren(h('h2', {}, 'Time ran out'), h('p', {}, 'Nobody settled it in time, so nobody paid anything.'));
      mine.close();
      return;
    }
    showState(people, able, junk, problems, result);
    mine.show({ people, able, result });
  }

  function showPaid(receipt, people) {
    // People stay in their flats, in the order they joined.
    const everyone = [...new Set([...people.map((p) => p.who), ...receipt.paid.keys()])];
    const paid = [...receipt.paid].map(([who, share]) => ({ name: nameOf(who), share }));
    block.update(everyone.map((who, i) => {
      const name = nameOf(who);
      if (receipt.paid.has(who)) return { name, state: 'paid', paid: receipt.paid.get(who), order: i };
      // Without the transaction's details, don't claim that anyone did or didn't pay.
      return paid.length ? { name, state: 'shut', note: 'not charged' } : { name, state: 'open', note: 'signed' };
    }), { paid: true, text: 'Paid' });
    until.textContent = receipt.at ? `Settled on ${time(Date.parse(receipt.at) / 1000)}.` : 'Settled.';
    shareBox.remove();
    goesTo.remove();
    summary.replaceChildren(
      h('h2', {}, 'Paid, all at once'),
      paid.length ? h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Who'), h('th', {}, 'Paid'))),
        h('tbody', {}, paid.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.name), h('td', {}, money(p.share))))),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Paid to ', accountLink(plan.payee, `${plan.payee.slice(0, 4)}…${plan.payee.slice(-4)}`)), h('td', {}, `+${money(plan.goal)}`)))) : '',
      h('p', {}, receipt.hash ? txLink(receipt.hash) : `Settled in ledger ${receipt.ledger}.`));
    mine.close();
  }

  /** The organiser's way to clear entries off the board. */
  function removeButton(who, label) {
    if (plan.organiser !== key.publicKey()) return null;
    const button = h('button', { class: 'plain', onclick: during(async () => {
      button.disabled = true;
      button.textContent = 'Removing…';
      try {
        await onlyif.remove({ contract, id, who, organiser: key });
        await redraw();
      } catch (e) {
        console.error(e);
        button.disabled = false;
        button.textContent = `${label} (that didn’t work, try again)`;
      }
    }) }, label);
    return button;
  }

  /** What anyone could do to make it work, in words. */
  function waysOut(able) {
    const { join, relax } = unlock(plan.goal, able, onlyif.MAX_GROUP);
    const ways = [
      join && `${join.people === 1 ? 'One more person' : `${join.people} more people`}, for ${money(join.each)} or more${join.people === 1 ? '' : ' each'}${join.everyone ? '' : ' (though not everybody here would be in)'}.`,
      ...relax.map((p) => `${nameOf(p.who)}, by dropping their conditions.`),
    ].filter(Boolean);
    return ways.length > 0 && h('div', { class: 'ways' }, h('p', {}, h('strong', {}, 'Any one of these would make it work:')), h('ul', {}, ways.map((w) => h('li', {}, w))));
  }

  function showState(people, able, junk, problems, result) {
    const status = h('div', { class: 'status', role: 'status' });
    const settle = h('button', { class: 'main', onclick: () => runWith(settle, status, 'Checking everyone once more…', during(async (say) => {
      let news = '';
      try {
        await ready(key);
        const { able } = await load({ checkAll: true });
        // Never charge anyone more than this page was showing when the button was pressed.
        const latest = findGroup(plan.goal, able, onlyif.MAX_GROUP);
        if (!latest.ready || latest.tooMany || costsMore(result, latest)) {
          return await redraw('Nobody was charged. Someone’s pledge changed a moment ago, so look at this again first.');
        }
        say('Charging everyone at once…');
        const blamed = await settleBest(onlyif, { contract, id, payer: key, goal: plan.goal, able });
        if (blamed) {
          checker.markBroken(blamed);
          news = `Nobody was charged. ${nameOf(blamed.who)}’s signature doesn’t work any more, so they’re out. It still works without them, but look at the new shares first.`;
        }
      } catch (e) {
        // Error 103: someone else settled it a moment earlier, so show that.
        if (e.code !== 103) throw new Error(e.unknown ? `${e.message} This page keeps checking.` : `${explain(e)} Nobody was charged.`);
      }
      await redraw(news);
    })) }, 'Charge everyone now');

    summary.replaceChildren(...[!people.length ? [h('h2', {}, 'Be the first to sign'), h('p', {}, 'Then send the link to the others.')] : [
      h('h2', {}, result.ready ? `${result.group.length === 1 ? 'One person can' : `These ${result.group.length} people can`} go ahead` : 'It doesn’t fit together yet'),
      h('ul', { class: 'terms' }, people.map((p, i) => h('li', {}, h('strong', {}, nameOf(p.who)), ` ${terms(p, nameOf)}`, problems[i] ? h('em', {}, ` (${problems[i]})`) : '', ' ', !mine.isMe(p.who) && removeButton([p.who], 'Remove')))),
      notice && h('p', { class: 'refusal', role: 'alert' }, notice),
      result.ready
        ? [h('p', {}, `Everyone’s conditions hold. ${money(result.shares[0]) === money(result.shares.at(-1)) ? `${result.group.length === 1 ? `${nameOf(result.group[0].who)} would pay` : 'Each pays'} ${money(result.shares[0])}.` : `Shares run from ${money(result.shares[0])} to ${money(result.shares.at(-1))}.`} ${clock() < settleFrom ? '' : 'Anyone can press this.'}`),
          result.extra > 0 && h('p', { class: 'small' }, `One Stellar transaction has room for ${onlyif.MAX_GROUP} people, so ${result.extra} with the lowest limits won’t be charged.`),
          result.tooMany ? h('p', { class: 'bad' }, `More than ${onlyif.MAX_GROUP} people don’t fit in one Stellar transaction, so this group is too large to settle.`)
            : clock() < settleFrom ? h('p', {}, h('strong', {}, `It can be settled from ${time(settleFrom)}.`), ' Until then more people can join, and that can only lower the price for the rest.')
              : settle, status]
        : [h('ol', { class: 'chain' }, result.out.map((o) => h('li', {}, whyOut(o, nameOf)))),
          !result.out.length && h('p', {}, `Everyone’s conditions hold, but it’s ${money(result.short)} short.`),
          waysOut(able)],
    ], junk.length && h('p', { class: 'small' }, `${junk.length === 1 ? 'One entry on the board isn’t a valid pledge and is' : `${junk.length} entries on the board aren’t valid pledges and are`} ignored. `, removeButton(junk, 'Clear them off'))].flat(3).filter(Boolean));
  }

  const tick = async () => {
    await refresh().catch((e) => console.warn('Could not refresh', e));
    if (!isGone()) setTimer(setTimeout(tick, document.hidden ? POLL_MS * 5 : POLL_MS));
  };
  await tick();
}
