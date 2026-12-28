// Your own pledge on a plan's page: the form, withdrawing, and which account signs.
import { CONTRACT as contract } from './config.js';
import { unlock } from './group.js';
import { eurosOf, ready } from './me.js';
import * as onlyif from './onlyif.js';
import { explain, h, money, need, parseMoney, submitForm, terms } from './ui.js';
import { connectWallet } from './wallet.js';

/**
 * `key` is this browser's account. It pays the fees, and signs unless a wallet does.
 * `during(work)` keeps the page from redrawing while something is going on, and
 * `redraw()` shows the result.
 */
export function pledgePanel({ id, plan, key, nameOf, during, redraw }) {
  const el = h('section', { class: 'step' });
  let signer = key;
  let me = key.publicKey();
  let form = null; // the form on the page, if someone is filling it in
  let justLeft = false;
  let latest = null; // what the page last showed
  let working = false;
  const title = h('h2');
  const said = h('p', { class: 'lead' });

  /** One thing at a time: signing, withdrawing and switching accounts don't mix. */
  const alone = (work) => during(async (...args) => {
    if (working) return;
    working = true;
    const others = [...el.querySelectorAll('button:enabled')];
    others.forEach((b) => { b.disabled = true; });
    try { return await work(...args); } finally {
      working = false;
      others.forEach((b) => { b.disabled = false; });
    }
  });

  // The organiser can take a pledge off the board, but its signature still works.
  // So this browser remembers what it signed, until that is withdrawn.
  const signedKey = () => `onlyif-signed:${id}:${me}`;
  const hasSigned = () => localStorage.getItem(signedKey()) !== null;
  const cancel = async () => {
    await ready(key); // it pays the fee, and in a new browser it's still empty
    await onlyif.withdraw({ contract, id, signer, payer: key });
    localStorage.removeItem(signedKey());
  };

  function show(now) {
    latest = now;
    const { people, able, result } = now;
    const others = people.filter((p) => p.who !== me);
    // Don't take the form away from someone who is typing. Only the list of people
    // they can name has to keep up.
    const old = people.find((p) => p.who === me);
    title.textContent = old ? 'You’re in' : 'Add your pledge';
    said.textContent = old ? `You said ${terms(old, nameOf)}.` : '';
    said.hidden = !old;
    if (form) return form.offer(others);

    const draft = pledgeForm(old, others);
    if (!old && people.length && !result.ready) {
      const { join } = unlock(plan.goal, able, onlyif.MAX_GROUP);
      if (join?.people === 1 && join.everyone) draft.tip.textContent = `${money(join.each)} or more from you, without conditions, would make it work.`;
    }
    const loose = !old && hasSigned();
    el.replaceChildren(...[
      title,
      !old && justLeft && h('p', { role: 'status' }, h('strong', {}, 'You’ve withdrawn.'), ' Your old signature no longer works.'),
      loose && h('p', { class: 'refusal' }, h('strong', {}, 'You signed before, and that still counts.'), ' Your pledge isn’t on the board any more, but someone who kept a copy could use it. Withdraw to cancel it, or sign again to replace it.'),
      said,
      h('p', {}, old ? 'Your money is still in your account. You can change your mind until it’s settled.' : 'You sign what you’d agree to. Your money stays in your account until everything fits.'),
      old ? changeLater(draft) : draft.el, (old || loose) && h('p', { class: 'after' }, withdrawButton()), walletChoice()].filter(Boolean));
  }

  /** Once you're in, the form is out of the way until you want it. */
  function changeLater(draft) {
    const box = h('details', { ontoggle: () => {
      if (working || !box.isConnected) return;
      form = box.open ? draft : null;
      if (!form) show(latest); // catch up with what changed meanwhile
    } }, h('summary', {}, 'Change my pledge'), draft.el);
    return box;
  }

  function pledgeForm(old, others) {
    const name = h('input', { id: 'name', maxlength: 24, required: true, autocomplete: 'given-name', value: old?.name ?? localStorage.getItem('onlyif-name') ?? '' });
    const cap = h('input', { id: 'cap', inputmode: 'decimal', required: true, value: old ? String(Number(old.cap) / 1e7) : '' });
    const min = h('input', { id: 'min', type: 'number', min: 1, max: onlyif.MAX_GROUP, value: old?.minPeople ?? 1 });
    const tip = h('p', { class: 'small' });
    const friends = h('fieldset', {});
    // People come and go on the board, for example while they replace a pledge. A
    // condition someone chose never disappears because of that.
    const chosen = new Set(old?.needs);
    const offer = (list) => {
      const here = list.map((p) => p.who);
      const listed = [...here.filter((who, i) => i < 20 || chosen.has(who)), ...[...chosen].filter((who) => !here.includes(who))];
      const label = (who) => {
        const twice = listed.some((other) => other !== who && nameOf(other) === nameOf(who));
        return `${nameOf(who)}${twice ? ` (${who.slice(0, 4)}…${who.slice(-4)})` : ''}${here.includes(who) ? '' : ' (not in right now)'}`;
      };
      friends.hidden = !listed.length;
      friends.replaceChildren(h('legend', {}, 'and only if they’re in'), ...listed.map((who) => {
        const box = h('input', { type: 'checkbox', value: who, checked: chosen.has(who), onchange: () => { if (box.checked) chosen.add(who); else chosen.delete(who); } });
        return h('label', { class: 'pick' }, box, label(who));
      }));
    };
    offer(others);

    const draft = { tip, offer };
    draft.el = h('form', { class: 'form', oninput: () => { form = draft; } },
      h('label', { for: 'name' }, 'Your name'), name,
      h('label', { for: 'cap' }, 'I’m in for up to, in test euros'), cap, tip,
      h('label', { for: 'min' }, 'only if this many people join, me included'), min,
      friends,
      h('button', { type: 'submit', class: 'main' }, old ? 'Replace my pledge' : 'Sign my pledge'));

    submitForm(draft.el, 'Signing…', alone(async (say) => {
      form = draft;
      const mine = { cap: parseMoney(cap.value), minPeople: Number(min.value) || 1, needs: [...chosen] };
      need(name.value.trim(), 'Add your name so the others know who you are.');
      need(mine.cap !== null, 'Write the amount as a number, like 150 or 12.50.');
      need(mine.cap > 0n, 'The amount has to be more than €0.');
      need(mine.needs.length <= onlyif.MAX_NEEDS, `You can name up to ${onlyif.MAX_NEEDS} people.`);
      await sign(name.value.trim(), mine, old, say);
      form = null;
      await redraw();
    }));
    return draft;
  }

  async function sign(name, mine, old, progress) {
    const say = (text) => progress(signer === key ? text : `${text} Approve it in your wallet.`);
    say('Getting your test account ready…');
    if (signer !== key) await ready(key);
    await ready(signer, mine.cap, key);
    need(await eurosOf(me) >= mine.cap, 'Test accounts get up to €1,000, so sign for less than that.');
    // An older signature would still work next to a new one, so cancel it first.
    // A wallet may have signed in another browser, so there it always does.
    if (old || hasSigned() || signer !== key) {
      say('Cancelling any older pledge…');
      await cancel();
    }
    try {
      await signAndPost(name, mine, say);
    } catch (e) {
      if (!old || e.unknown) throw e;
      throw new Error(`Your old pledge is cancelled, but the new one isn’t in, so you’re not in right now. ${explain(e)}`);
    }
  }

  async function signAndPost(name, mine, say) {
    say('Signing your pledge…');
    const [round, until] = await Promise.all([onlyif.getRound(contract, id, me), onlyif.ledgerAt(Number(plan.deadline))]);
    const pledge = await onlyif.signPledge({ contract, token: plan.token, id, signer, ...mine, round, until });
    localStorage.setItem(signedKey(), '1');
    say('Putting it on the board…');
    await onlyif.post({ contract, id, signer, payer: key, text: JSON.stringify({ name, pledge }) });
    localStorage.setItem('onlyif-name', name);
  }

  function withdrawButton() {
    const button = h('button', { onclick: alone(async () => {
      button.disabled = true;
      button.textContent = 'Withdrawing…';
      try {
        await cancel();
        form = null;
        justLeft = true;
        await redraw();
      } catch (e) {
        console.error(e);
        button.disabled = false;
        button.textContent = 'Withdraw';
        button.after(h('p', { class: 'bad', role: 'alert' }, `That didn’t work, so you may still be in. ${explain(e)}`));
      }
    }) }, 'Withdraw');
    return button;
  }

  /** Lets people sign with their own wallet. Without one, everything still works. */
  function walletChoice() {
    const status = h('span', { role: 'status' });
    const use = (next) => {
      signer = next;
      me = next.publicKey();
      form = null;
      return redraw();
    };
    if (signer !== key) {
      return h('p', { class: 'small' }, `Signing with your wallet, ${me.slice(0, 4)}…${me.slice(-4)}. This browser’s test account pays the fees. `,
        h('button', { type: 'button', class: 'plain', onclick: () => working || use(key).catch(console.error) }, 'Stop using the wallet'));
    }
    const button = h('button', { type: 'button', class: 'plain', onclick: async () => {
      button.disabled = true;
      status.textContent = ' Asking your wallet…';
      try {
        const wallet = await connectWallet();
        if (working) throw new Error('Your pledge is still being sent. Connect the wallet when that’s done.');
        await use(wallet);
      } catch (e) {
        status.textContent = ` ${explain(e)}`;
        button.disabled = false;
      }
    } }, 'Sign with Varial (Freighter) instead');
    return h('p', { class: 'small' }, 'You’re signing with a test account that this browser keeps. ', button, status);
  }

  return { el, show, isMe: (who) => who === me, close: () => el.replaceChildren() };
}
