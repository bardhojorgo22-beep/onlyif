// The guided demo: five neighbours have signed, and the visitor is the one
// person missing. Every step is a real testnet transaction or a real refusal.
import { Keypair, scValToNative } from '@stellar/stellar-sdk';
import { crowd, fund, giveEuros } from './accounts.js';
import { building, flatsFor } from './building.js';
import { CONTRACT as contract, EURO as token } from './config.js';
import { findGroup } from './group.js';
import * as onlyif from './onlyif.js';
import { h, money, runWith, terms, txLink, whyOut } from './ui.js';

const X = 10_000_000n;
const GOAL = 900n * X;
const NAMES = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eva'];
const TERMS = [
  { cap: 250n * X, minPeople: 5, needs: [] },
  { cap: 200n * X, minPeople: 1, needs: ['Ana'] },
  { cap: 150n * X, minPeople: 6, needs: [] },
  { cap: 100n * X, minPeople: 1, needs: [] },
  { cap: 200n * X, minPeople: 1, needs: ['Cleo'] },
];

export function demo() {
  const block = building(6);
  const steps = h('div', { class: 'steps' });
  const el = h('div', { class: 'stage' }, block.el, steps);
  const world = {};
  const nameOf = (who) => world.names?.get(who) ?? who;

  const step = (...kids) => {
    const box = h('section', { class: 'step' }, kids);
    steps.append(box);
    if (steps.children.length > 1) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return box;
  };

  /** Shows the block as it would look with these pledges. */
  function look(pledges) {
    const result = findGroup(GOAL, pledges);
    block.update(flatsFor(pledges, result, nameOf), {
      text: result.ready ? 'Everyone’s conditions hold' : 'Lift out of order',
    });
    return result;
  }

  /** A button that runs something on the network and reports what happened. */
  function action(label, busy, run, cls = '') {
    const status = h('div', { class: 'status', role: 'status' });
    const button = h('button', { class: cls, onclick: () => runWith(button, status, busy, run) }, label);
    return { button, status };
  }

  const verdict = (e) => h('div', { class: 'refusal' },
    h('strong', {}, e.code ? 'The contract said no.' : 'The network said no.'),
    e.code ? ` ${e.message}` : /Error\(Auth/.test(e.detail) ? ' The signature doesn’t match those terms.' : ` ${e.message}`, ' Nobody was charged.', e.code && h('span', { class: 'small' }, ` (Contract error ${e.code})`));

  // ---- opening ----

  const names = [...NAMES, 'You'];
  const preview = TERMS.map((t, i) => ({ who: NAMES[i], ...t }));
  look(preview);

  /** Makes the accounts, hands out test euros and opens the plan. */
  async function setUp() {
    const bank = await fund(Keypair.random());
    const keys = await crowd(bank, 7, '20');
    Object.assign(world, {
      bank, people: keys, firm: keys[6].publicKey(), names: new Map(names.map((n, i) => [keys[i].publicKey(), n])),
    });
    const [plan] = await Promise.all([makePlan('New lift'), giveEuros(keys)]);
    Object.assign(world, plan);
    return plan;
  }

  // This takes about 15 seconds on the test network, so it starts while people are
  // still reading. If it fails, or the plan has nearly run out, the button starts over.
  let ready = null;
  const early = setTimeout(() => { ready = setUp().catch(() => null); }, 800);

  const start = action('Bring in the neighbours', 'Setting up, up to 15 seconds…', async () => {
    clearTimeout(early);
    const plan = await ready;
    if (!plan || plan.deadline - onlyif.now() < 1200) await setUp();
    start.button.remove();
    meet();
    return h('p', {}, 'The plan is on Stellar’s test network. ', txLink(world.planHash));
  }, 'main');

  step(
    h('h1', {}, 'Everyone pays, or nobody does.'),
    h('p', { class: 'lead' }, `The lift is broken and the repair costs ${money(GOAL)}. Five neighbours would pay, each on their own conditions. You live here too.`),
    h('p', {}, 'Nobody hands over money first, and nobody has to hold it. Each person signs what they’d agree to. When it all fits, one transaction charges everyone at once.'),
    start.button, start.status,
    h('p', { class: 'small' }, 'This runs on Stellar’s test network with test euros. No wallet or sign-up. The demo settles straight away; a real plan can first give everyone time to join.'),
  );

  async function makePlan(title) {
    await onlyif.latestLedger();
    const deadline = Math.floor(onlyif.now()) + 3600;
    const opened = await onlyif.openPlan({ contract, token, title, organiser: world.bank, payee: world.firm, goal: GOAL, deadline });
    const until = await onlyif.ledgerAt(deadline);
    const { id } = opened;
    const slips = await Promise.all(TERMS.map((t, i) => sign(id, until, i, t)));
    return { id, until, deadline, planHash: opened.hash, slips };
  }

  const keyOf = (name) => world.people[names.indexOf(name)].publicKey();
  const sign = async (id, until, i, t) => onlyif.readPledge(await onlyif.signPledge({
    contract, token, id, until, signer: world.people[i], cap: t.cap, minPeople: t.minPeople, needs: t.needs.map(keyOf),
  }));
  const settle = (slips, id = world.id) => onlyif.settle({ contract, id, slips, payer: world.bank });

  // ---- five signatures, nothing works ----

  function meet() {
    // Everyone starts open, so you see the shutters fall one after another.
    const result = findGroup(GOAL, world.slips);
    block.update(flatsFor(world.slips, { group: world.slips, out: [] }, nameOf), { text: 'Five signatures in' });
    setTimeout(() => look(world.slips), 1200);
    const all = world.slips.reduce((s, p) => s + p.cap, 0n);
    const join = h('button', { class: 'main', onclick: () => { join.remove(); you(); } }, 'Add my signature');
    const early = action('Try to charge them anyway', 'Asking the contract…', async () => {
      try { await settle(world.slips); } catch (e) {
        if (!(e instanceof onlyif.Refused)) throw e;
        return verdict(e);
      }
      throw new Error('That should not have worked.');
    });
    step(
      h('h2', {}, 'Five have signed, and it still doesn’t work'),
      h('ul', { class: 'terms' }, world.slips.map((p) => h('li', {}, h('strong', {}, nameOf(p.who)), ` ${terms(p, nameOf)}`))),
      whatWasSigned(world.slips[0]),
      h('p', {}, `Together they’d cover ${money(all)}. But look at the building:`),
      h('ol', { class: 'chain' }, result.out.map((o) => h('li', {}, whyOut(o, nameOf)))),
      h('div', { class: 'row' }, join, early.button), early.status,
    );
  }

  /** The signature itself, read back from the bytes that Ana's key signed. */
  function whatWasSigned(pledge) {
    const transfer = pledge.entry.rootInvocation.subInvocations[0].function.value;
    const [, to, amount] = transfer.args.map(scValToNative);
    const row = (name, ...value) => [h('dt', {}, name), h('dd', {}, value)];
    return h('details', {},
      h('summary', {}, 'See exactly what Ana signed'),
      h('p', {}, 'One permission for one call. It holds her own terms and a single transfer. She doesn’t need to know who else signs.'),
      h('dl', {},
        row('May be used by', `OnlyIf’s ${pledge.action}, for plan ${pledge.id.slice(0, 8)}… only`),
        row('Her terms', terms(pledge, nameOf)),
        row('Allows', `one ${transfer.functionName} of ${money(amount)} to ${to === contract ? 'the contract' : to}, which returns what isn’t needed in the same transaction`),
        row('Runs out', `at ledger ${pledge.until}, soon after the plan’s deadline`)),
      h('p', { class: 'small' }, 'The signed entry, as it goes into the transaction:'),
      h('code', { class: 'raw' }, pledge.slip));
  }

  // ---- the visitor's own terms ----

  function you() {
    const cap = h('input', { type: 'range', min: 20, max: 400, step: 10, value: 200, id: 'cap' });
    const capOut = h('output', { for: 'cap' });
    const min = h('select', { id: 'min' }, [1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n }, n === 1 ? 'any number of people join' : `at least ${n} people join`)));
    const needs = h('select', { id: 'needs' }, h('option', { value: '' }, 'nobody in particular'), NAMES.map((n) => h('option', { value: n }, n)));
    const hint = h('p', { class: 'hint', role: 'status' });
    const mine = () => ({ cap: BigInt(cap.value) * X, minPeople: Number(min.value), needs: needs.value ? [needs.value] : [] });

    const refresh = () => {
      const t = mine();
      capOut.textContent = money(t.cap);
      const r = look([...world.slips, { who: world.people[5].publicKey(), ...t, needs: t.needs.map(keyOf) }]);
      const me = r.group.findIndex((g) => nameOf(g.who) === 'You');
      hint.textContent = r.ready && me >= 0
        ? `That does it. ${r.group.length} people, and you’d pay ${money(r.shares[me])}.`
        : r.group.length === 6 ? `Everyone would be in, but it’s ${money(r.short)} short.`
          : 'With these conditions it still doesn’t fit together.';
      hint.classList.toggle('good', r.ready && me >= 0);
      return r;
    };
    [cap, min, needs].forEach((x) => x.addEventListener('input', refresh));

    const signIt = action('Sign my pledge', 'Signing…', async () => {
      const pledge = await sign(world.id, world.until, 5, mine());
      world.all = [...world.slips, pledge];
      const r = look(world.all);
      if (!r.ready) {
        return h('p', {}, 'Signed, and the money is still in your account. It just can’t go ahead yet. Change your terms and sign again.');
      }
      [cap, min, needs].forEach((x) => { x.disabled = true; });
      signIt.button.remove();
      finish();
      return h('p', {}, 'Signed. That sent nothing and cost nothing: it’s only a signature, made in your browser.');
    }, 'main');

    step(
      h('h2', {}, 'You’re the one who’s missing'),
      h('div', { class: 'form' },
        h('label', { for: 'cap' }, 'I’m in for up to ', capOut), cap,
        h('label', { for: 'min' }, 'only if'), min,
        h('label', { for: 'needs' }, 'and only with'), needs),
      hint, signIt.button, signIt.status,
    );
    refresh();
  }

  // ---- everyone pays ----

  /** Settles, or finds out that it already happened if the connection dropped. */
  async function settleOnce() {
    try {
      const { hash, value } = await settle(world.all);
      return { hash, paid: new Map(findGroup(GOAL, world.all).group.map((p, i) => [p.who, value[i]])) };
    } catch (e) {
      const receipt = (e.code === 103 || e.unknown) && await onlyif.getReceipt({ contract, token, id: world.id });
      if (!receipt?.hash) throw e;
      return receipt;
    }
  }

  function finish() {
    const go = action('Charge everyone now', 'One transaction, six people…', async () => {
      const done = await settleOnce();
      const { paid } = done;
      block.update(world.all.map((p, i) => ({ name: nameOf(p.who), state: 'paid', paid: paid.get(p.who), order: i })), { paid: true, text: 'Lift repaired' });
      go.button.remove();
      again();
      return [
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Who'), h('th', {}, 'Said up to'), h('th', {}, 'Paid'))),
          h('tbody', {}, world.all.map((p) => h('tr', {}, h('th', { scope: 'row' }, nameOf(p.who)), h('td', {}, money(p.cap)), h('td', {}, money(paid.get(p.who)))))),
          h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Lift company'), h('td', {}, ''), h('td', {}, `+${money(GOAL)}`)))),
        h('p', {}, 'Six signatures, six payments and one transaction. The contract held the money only while that transaction ran. ', txLink(done.hash)),
      ];
    }, 'main');
    step(
      h('h2', {}, 'Every shutter is up'),
      h('p', {}, 'All six sets of conditions hold. Anyone can press the button now, because nobody can be charged beyond what they signed.'),
      go.button, go.status,
    );
  }

  // ---- attacks ----

  function again() {
    const buttons = [];
    const trial = (title, busy, run) => {
      // One at a time: they use the same accounts.
      const a = action(title, busy, async (say) => {
        buttons.forEach((b) => { b.disabled = true; });
        try {
          const answer = await run(say);
          block.update(world.all.map((p) => ({ name: nameOf(p.who), state: 'shut', note: 'not charged' })), { text: 'Nobody was charged' });
          return answer;
        } finally {
          buttons.forEach((b) => { b.disabled = false; });
        }
      });
      buttons.push(a.button);
      return h('li', {}, a.button, a.status);
    };
    const fresh = async (say) => {
      say('Starting a second plan with the same six people…');
      const plan = await makePlan('Second try');
      plan.all = [...plan.slips, await sign(plan.id, plan.until, 5, { cap: 200n * X, minPeople: 1, needs: [] })];
      look(plan.all);
      return plan;
    };
    step(
      h('h2', {}, 'Now try to cheat'),
      h('p', {}, 'Each one starts a new plan with six signed pledges, then breaks something.'),
      h('ul', { class: 'trials' },
        trial('Ben spends his money after signing', 'Setting up…', async (say) => {
          const plan = await fresh(say);
          const tx = await onlyif.prepare(onlyif.settlement({ contract, id: plan.id, slips: plan.all, payer: world.bank }));
          say('The settlement is ready to send. Ben empties his account…');
          const ben = world.people[1];
          const left = await onlyif.getMoney(token, ben.publicKey());
          const spent = left - 20n * X;
          await onlyif.transfer({ token, from: ben, to: world.firm, amount: spent });
          const ana = await onlyif.getMoney(token, keyOf('Ana'));
          say('Sending the settlement…');
          try { await onlyif.submit(tx); } catch (e) {
            if (e.detail !== 'FAILED') throw e;
            // Ben gets his money back, so the other two tricks start fresh.
            await onlyif.transfer({ token, from: world.people[6], to: ben.publicKey(), amount: spent });
            const same = ana === await onlyif.getMoney(token, keyOf('Ana'));
            return h('div', { class: 'refusal' }, h('strong', {}, 'The whole transaction failed.'),
              same ? ' Ben couldn’t pay, so nobody did. Ana still has every cent. ' : ' ', txLink(e.hash, 'See it fail on the ledger'));
          }
          throw new Error('That should have failed.');
        }),
        trial('Someone raises Dan’s limit', 'Setting up…', async (say) => {
          const plan = await fresh(say);
          say('Changing Dan’s 100 to 200…');
          const forged = plan.all.map((p) => nameOf(p.who) === 'Dan' ? { ...p, cap: 200n * X } : p);
          return expectNo(() => settle(forged, plan.id));
        }),
        trial('Eva changes her mind', 'Setting up…', async (say) => {
          const plan = await fresh(say);
          say('Eva withdraws…');
          const gone = await onlyif.withdraw({ contract, id: plan.id, signer: world.people[4] });
          say('Trying to use her old signature…');
          const no = await expectNo(() => settle(plan.all, plan.id));
          return [no, h('p', {}, txLink(gone.hash, 'See Eva withdraw'))];
        })),
      h('div', { class: 'apart' }, h('h2', {}, 'Your turn'), h('p', {}, 'Start a plan, send the link round, and let everyone add their own conditions.'),
        h('a', { class: 'button', href: '#/new' }, 'Start a plan with real people')),
    );
  }

  async function expectNo(run) {
    try { await run(); } catch (e) {
      if (e instanceof onlyif.Refused) return verdict(e);
      throw e;
    }
    throw new Error('That should not have worked.');
  }

  return { el, leave: () => clearTimeout(early) };
}
