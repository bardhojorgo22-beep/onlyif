// Who is really in: the pledges on a plan's board, checked against the ledger.
import { findGroup } from './group.js';
import { MAX_GROUP, Refused, sortBoard } from './onlyif.js';

/** Error codes from the token for an account that has never held it. */
const NEVER_HELD = [6, 13];

/**
 * Euros an account has. One that can't hold any yet has none. Any other failure
 * is passed on: not getting an answer is not the same as having no money.
 */
export async function balanceOf(chain, token, who) {
  try {
    return await chain.getMoney(token, who);
  } catch (e) {
    if (e instanceof Refused && NEVER_HELD.includes(e.code)) return 0n;
    throw e;
  }
}

/**
 * Returns a function that loads the board. `chain` does the reading (onlyif.js).
 * A pledge that was fine is only checked again when asked, to keep the number of
 * requests down. One with a problem is checked every time, so it can recover.
 */
export function crew(chain, { contract, token, id }) {
  const fine = new Set();

  async function problemWith(p) {
    const [round, balance] = await Promise.all([
      chain.getRound(contract, id, p.who), balanceOf(chain, token, p.who)]);
    if (round !== p.round) return 'withdrew';
    return balance < p.cap ? 'doesn’t have the money right now' : null;
  }

  return async function load({ checkAll = false } = {}) {
    const [entries, { sequence: ledger }] = await Promise.all([chain.getBoard(contract, id), chain.server.getLatestLedger()]);
    const { pledges: people, junk } = sortBoard(entries, { contract, token, id, ledger });
    const problems = await Promise.all(people.map(async (p) => {
      if (fine.has(p.slip) && !checkAll) return null;
      const problem = await problemWith(p);
      if (problem) fine.delete(p.slip); else fine.add(p.slip);
      return problem;
    }));
    return { people, junk, problems, able: people.filter((_, i) => !problems[i]) };
  };
}

/** Refusals that are about the plan or the timing, not about one person's pledge. */
const ABOUT_THE_PLAN = [102, 103, 104, 113];

/**
 * Settles with the largest group in `able`. If the network refuses, one pledge may
 * look fine and still not work, for example because its owner gave up their key.
 * So this looks for one person whose absence makes it work, and goes ahead
 * without them. Returns them as `without`.
 */
export async function settleBest(chain, { contract, id, payer, goal, able }) {
  const best = findGroup(goal, able, MAX_GROUP);
  if (!best.ready || best.tooMany) throw new Error('Something changed a moment ago, and it doesn’t fit together any more.');
  try {
    await chain.settle({ contract, id, slips: best.group, payer });
    return { without: null };
  } catch (e) {
    if (!(e instanceof Refused) || ABOUT_THE_PLAN.includes(e.code)) throw e;
    for (const person of best.group) {
      const rest = findGroup(goal, able.filter((p) => p !== person), MAX_GROUP);
      if (!rest.ready || rest.tooMany) continue;
      try {
        // Refused here means refused before sending, so trying costs nothing.
        const ready = await chain.prepare(chain.settlement({ contract, id, slips: rest.group, payer }));
        await chain.submit(ready);
        return { without: person };
      } catch (again) {
        if (!(again instanceof Refused)) throw again;
      }
    }
    throw e;
  }
}
