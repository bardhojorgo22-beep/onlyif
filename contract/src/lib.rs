//! OnlyIf: people agree to share a cost, each on their own conditions, and
//! nobody pays until everyone's conditions are met.
//!
//! A pledge is a signature, not a deposit. Each person signs one Soroban
//! authorization entry for `settle` that covers their own terms and nothing
//! about the other people. The money stays in their account. When enough
//! pledges fit together, anyone can hand them all to `settle`, which checks
//! every condition and moves everyone's money in one transaction, or none of it.
#![no_std]

mod split;
#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::TokenClient,
    xdr::ToXdr, Address, Bytes, BytesN, Env, IntoVal, Map, String, Vec,
};

/// Longest list of named people one pledge can depend on.
const MAX_NEEDS: u32 = 5;
/// Most pledges one plan's board shows. Fewer than that fit in one transaction,
/// so this leaves room for people whose conditions don't work out.
const MAX_BOARD: u32 = 100;
/// Longest signed pledge the board stores, in bytes.
const MAX_SLIP: u32 = 1536;
const MAX_TITLE: u32 = 120;

pub type PlanId = BytesN<32>;
/// Seconds per ledger, rounded down so storage outlives the deadline.
const LEDGER_SECONDS: u64 = 4;

/// Numbered from 101, because a token's own errors (1 to 13) come out of the
/// same call and must not be mistaken for these.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    /// The plan or the pledge has terms that can't work.
    BadTerms = 101,
    NoSuchPlan = 102,
    AlreadySettled = 103,
    DeadlinePassed = 104,
    /// Pledges must be listed from the smallest cap to the largest.
    NotSorted = 105,
    SamePersonTwice = 106,
    /// Someone wanted more people to take part.
    TooFewPeople = 107,
    /// Someone's pledge depends on a person who isn't in the group.
    PersonMissing = 108,
    /// The caps don't add up to the goal.
    GoalNotReached = 109,
    /// The person withdrew this pledge.
    PledgeWithdrawn = 110,
    BoardFull = 111,
    /// This exact plan exists already.
    AlreadyOpen = 112,
    /// The plan gives people until `settle_from` to join.
    TooEarly = 113,
}

/// What the group is paying for. A plan is identified by the hash of these
/// fields, so a signature that names a plan covers all of them.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub title: String,
    pub organiser: Address,
    pub payee: Address,
    pub token: Address,
    pub goal: i128,
    /// Unix time in seconds. Nothing can be settled before this moment, so the
    /// first group that fits can't shut out people who are still deciding. Zero
    /// means straight away.
    pub settle_from: u64,
    /// Unix time in seconds. Nothing can be settled from this moment on.
    pub deadline: u64,
}

/// One person's terms: "I'm in for up to `cap`, only if at least `min_people`
/// take part, and only if everyone in `needs` does."
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pledge {
    pub who: Address,
    pub cap: i128,
    pub min_people: u32,
    pub needs: Vec<Address>,
    /// The person's `round` when they signed. Withdrawing moves it on.
    pub round: u32,
}

#[contracttype]
enum Key {
    Plan(PlanId),
    Settled(PlanId),
    Round(PlanId, Address),
    Board(PlanId),
    Slip(PlanId, Address),
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub id: PlanId,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub id: PlanId,
    pub who: Address,
}

/// Kept short on purpose. The network caps the events of one transaction at
/// 16 KB, the transfers already say who paid what, and every byte here would
/// make the largest possible group smaller.
#[contractevent]
pub struct Settled {
    #[topic]
    pub id: PlanId,
    pub people: u32,
}

#[contract]
pub struct OnlyIf;

#[contractimpl]
impl OnlyIf {
    /// Starts a plan and returns its identifier.
    ///
    /// The identifier is a hash and not a counter, so any number of plans can
    /// start in the same ledger without getting in each other's way.
    pub fn open(env: Env, plan: Plan) -> Result<PlanId, Error> {
        plan.organiser.require_auth();
        let title = plan.title.len();
        if plan.goal <= 0
            || plan.deadline <= env.ledger().timestamp()
            || plan.settle_from >= plan.deadline
            || title == 0
            || title > MAX_TITLE
            || plan.payee == env.current_contract_address()
        {
            return Err(Error::BadTerms);
        }
        let id: PlanId = env.crypto().sha256(&plan.clone().to_xdr(&env)).into();
        let key = Key::Plan(id.clone());
        let store = env.storage().persistent();
        if store.has(&key) {
            return Err(Error::AlreadyOpen);
        }
        let max = env.storage().max_ttl();
        env.storage().instance().extend_ttl(max / 2, max);
        store.set(&key, &plan);
        keep_until(&env, &key, plan.deadline);
        Opened { id: id.clone() }.publish(&env);
        Ok(id)
    }

    /// Takes the money from everyone in `pledges` and pays the goal, all at
    /// once. Returns what each person paid, in the same order.
    ///
    /// Anyone can call this. What protects people is that each of them signed
    /// their own terms, and that every condition is checked here.
    pub fn settle(env: Env, id: PlanId, pledges: Vec<Pledge>) -> Result<Vec<i128>, Error> {
        let plan = Self::plan(env.clone(), id.clone())?;
        let now = env.ledger().timestamp();
        if now < plan.settle_from {
            return Err(Error::TooEarly);
        }
        if now >= plan.deadline {
            return Err(Error::DeadlinePassed);
        }
        let store = env.storage().persistent();
        if store.has(&Key::Settled(id.clone())) {
            return Err(Error::AlreadySettled);
        }

        let mut people = Map::new(&env);
        let mut caps = Vec::new(&env);
        let mut last_cap = 1;
        for p in pledges.iter() {
            if p.cap < last_cap {
                return Err(Error::NotSorted);
            }
            if people.contains_key(p.who.clone()) {
                return Err(Error::SamePersonTwice);
            }
            last_cap = p.cap;
            caps.push_back(p.cap);
            people.set(p.who, ());
        }
        for p in pledges.iter() {
            if p.min_people > pledges.len() {
                return Err(Error::TooFewPeople);
            }
            if p.needs.len() > MAX_NEEDS {
                return Err(Error::BadTerms);
            }
            if p.needs.iter().any(|n| !people.contains_key(n)) {
                return Err(Error::PersonMissing);
            }
            if p.round != Self::round(env.clone(), id.clone(), p.who) {
                return Err(Error::PledgeWithdrawn);
            }
        }
        let shares = split::split(&env, plan.goal, &caps).ok_or(Error::GoalNotReached)?;

        // Marked first, so a hostile token can't call back in and settle twice.
        store.set(&Key::Settled(id.clone()), &env.ledger().sequence());
        keep_until(&env, &Key::Settled(id.clone()), plan.deadline);

        // Each signature covers an exact transfer of the person's cap, because
        // nobody can know their final share when they sign. The unused part goes
        // straight back, so this contract holds nothing once the call ends.
        let here = env.current_contract_address();
        let token = TokenClient::new(&env, &plan.token);
        for p in pledges.iter() {
            p.who.require_auth_for_args(
                (id.clone(), p.cap, p.min_people, p.needs.clone(), p.round).into_val(&env),
            );
            token.transfer(&p.who, &here, &p.cap);
        }
        token.transfer(&here, &plan.payee, &plan.goal);
        for (p, share) in pledges.iter().zip(shares.iter()) {
            if p.cap > share {
                token.transfer(&here, &p.who, &(p.cap - share));
            }
        }

        Settled {
            id,
            people: pledges.len(),
        }
        .publish(&env);
        Ok(shares)
    }

    /// Cancels every pledge `who` has signed for this plan so far, including
    /// copies that other people kept. They can sign a new one afterwards.
    pub fn withdraw(env: Env, id: PlanId, who: Address) -> Result<(), Error> {
        who.require_auth();
        let plan = Self::plan(env.clone(), id.clone())?;
        let key = Key::Round(id.clone(), who.clone());
        let next = Self::round(env.clone(), id.clone(), who.clone()) + 1;
        env.storage().persistent().set(&key, &next);
        keep_until(&env, &key, plan.deadline);
        unlist(&env, &id, &Vec::from_array(&env, [who.clone()]));
        Withdrawn { id, who }.publish(&env);
        Ok(())
    }

    /// Puts a signed pledge on the plan's public board, so the group needs no
    /// server to find each other. The board is only a mailbox: `settle` never
    /// reads it, and trusts nothing but the signatures.
    pub fn post(env: Env, id: PlanId, who: Address, slip: Bytes) -> Result<(), Error> {
        who.require_auth();
        let plan = Self::plan(env.clone(), id.clone())?;
        if env.ledger().timestamp() >= plan.deadline {
            return Err(Error::DeadlinePassed);
        }
        if slip.len() > MAX_SLIP {
            return Err(Error::BadTerms);
        }
        let store = env.storage().temporary();
        let ttl = ledgers_until(&env, plan.deadline);
        let mut names = names(&env, &id);
        if !names.contains(&who) {
            if names.len() >= MAX_BOARD {
                return Err(Error::BoardFull);
            }
            names.push_back(who.clone());
            store.set(&Key::Board(id.clone()), &names);
            store.extend_ttl(&Key::Board(id.clone()), ttl, ttl);
        }
        let key = Key::Slip(id, who);
        store.set(&key, &slip);
        store.extend_ttl(&key, ttl, ttl);
        Ok(())
    }

    /// Takes entries off the board, so the organiser can clear out junk that
    /// uses up its places. It doesn't cancel anyone's pledge: a signature can
    /// still reach the group another way.
    pub fn remove(env: Env, id: PlanId, people: Vec<Address>) -> Result<(), Error> {
        let plan = Self::plan(env.clone(), id.clone())?;
        plan.organiser.require_auth();
        unlist(&env, &id, &people);
        Ok(())
    }

    /// Everything on a plan's board, with the account that put it there.
    pub fn board(env: Env, id: PlanId) -> Vec<(Address, Bytes)> {
        let store = env.storage().temporary();
        let mut entries = Vec::new(&env);
        for who in names(&env, &id).iter() {
            if let Some(slip) = store.get(&Key::Slip(id.clone(), who.clone())) {
                entries.push_back((who, slip));
            }
        }
        entries
    }

    pub fn plan(env: Env, id: PlanId) -> Result<Plan, Error> {
        let plan = env.storage().persistent().get(&Key::Plan(id));
        plan.ok_or(Error::NoSuchPlan)
    }

    /// The ledger the plan was settled in, if it was.
    pub fn settled(env: Env, id: PlanId) -> Option<u32> {
        env.storage().persistent().get(&Key::Settled(id.clone()))
    }

    /// The round `who` must sign for. It goes up each time they withdraw.
    pub fn round(env: Env, id: PlanId, who: Address) -> u32 {
        let round = env.storage().persistent().get(&Key::Round(id, who));
        round.unwrap_or(0)
    }
}

/// The accounts with an entry on a plan's board.
fn names(env: &Env, id: &PlanId) -> Vec<Address> {
    let names = env.storage().temporary().get(&Key::Board(id.clone()));
    names.unwrap_or(Vec::new(env))
}

/// Removes entries from a board and frees their places.
fn unlist(env: &Env, id: &PlanId, people: &Vec<Address>) {
    let store = env.storage().temporary();
    let mut names = names(env, id);
    let before = names.len();
    for who in people.iter() {
        if let Some(at) = names.first_index_of(&who) {
            names.remove(at);
            store.remove(&Key::Slip(id.clone(), who));
        }
    }
    if names.len() < before {
        store.set(&Key::Board(id.clone()), &names);
    }
}

fn ledgers_until(env: &Env, deadline: u64) -> u32 {
    let seconds = deadline.saturating_sub(env.ledger().timestamp());
    let ledgers = u32::try_from(seconds / LEDGER_SECONDS + 1).unwrap_or(u32::MAX);
    ledgers.min(env.storage().max_ttl())
}

/// Pays for an entry's storage up to the deadline, or as far as the network
/// allows. Entries that outlive this are archived, never forgotten.
fn keep_until(env: &Env, key: &Key, deadline: u64) {
    let ttl = ledgers_until(env, deadline);
    env.storage().persistent().extend_ttl(key, ttl, ttl);
}
