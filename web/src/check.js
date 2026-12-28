// Whether the pledges on a plan's board really work, checked against the ledger.
import { findGroup } from './group.js';
import { MAX_GROUP, Refused, sortBoard } from './onlyif.js';

/** Error codes from the token for an account that has never held it. */
const NEVER_HELD = [6, 13];
const NO_LONGER_SIGNS = 'this signature doesn’t work any more';
/** Refusals that are about the plan or the timing, not about one person's pledge. */
const ABOUT_THE_PLAN = [102, 103, 104, 113];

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
 * Reads a plan's board. `chain` does the reading (onlyif.js). A pledge that was
 * fine is only checked again when asked, to keep the number of requests down. One
 * with a problem is checked every time, so it can recover.
 */
export function pledgeChecker(chain, { contract, token, id }) {
  const fine = new Set();
  const broken = new Set();
  const seen = new Map();

  async function problemWith(p) {
    if (broken.has(p.slip)) return NO_LONGER_SIGNS;
    const [round, balance, signs] = await Promise.all([
      chain.getRound(contract, id, p.who), balanceOf(chain, token, p.who), chain.canSign(p.who)]);
    if (round !== p.round) return 'withdrew';
    if (!signs) return NO_LONGER_SIGNS;
    return balance < p.cap ? 'doesn’t have the money right now' : null;
  }

  async function check({ checkAll = false } = {}) {
    const [entries, { sequence: ledger }] = await Promise.all([chain.getBoard(contract, id), chain.latestLedger()]);
    const { pledges: people, junk } = sortBoard(entries, { contract, token, id, ledger, seen });
    const problems = await Promise.all(people.map(async (p) => {
      if (fine.has(p.slip) && !checkAll) return null;
      const problem = await problemWith(p);
      if (problem) fine.delete(p.slip); else fine.add(p.slip);
      return problem;
    }));
    return { people, junk, problems, able: people.filter((_, i) => !problems[i]) };
  }

  const markBroken = (p) => { broken.add(p.slip); fine.delete(p.slip); };
  return { check, markBroken };
}

/**
 * Settles with the largest group in `able`. Returns null when that worked.
 *
 * A pledge can look fine and still not work. If the contract refuses, this first
 * makes sure it wasn't a passing problem. Then it looks for one person whose absence
 * would make it work and returns them. It doesn't settle without them: the others would
 * pay more, so someone should see the new shares and decide.
 */
export async function settleBest(chain, { contract, id, payer, goal, able }) {
  const best = findGroup(goal, able, MAX_GROUP);
  if (!best.ready || best.tooMany) throw new Error('Something changed a moment ago, and it doesn’t fit together any more.');
  const settle = () => chain.settle({ contract, id, slips: best.group, payer });
  const wouldWork = async (group) => {
    try {
      await chain.prepare(chain.settlement({ contract, id, slips: group, payer }));
      return true;
    } catch (e) {
      if (e instanceof Refused) return false;
      throw e;
    }
  };
  try {
    await settle();
  } catch (e) {
    if (!(e instanceof Refused) || !e.byContract || ABOUT_THE_PLAN.includes(e.code)) throw e;
    if (!await wouldWork(best.group)) {
      for (const person of best.group) {
        const rest = findGroup(goal, able.filter((p) => p !== person), MAX_GROUP);
        if (rest.ready && !rest.tooMany && await wouldWork(rest.group)) return person;
      }
      throw e;
    }
    await settle();
  }
  return null;
}
