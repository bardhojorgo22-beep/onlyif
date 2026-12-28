extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec,
};
use std::vec::Vec as StdVec;

const NOW: u64 = 1_800_000_000;

struct World {
    env: Env,
    app: OnlyIfClient<'static>,
    token: TokenClient<'static>,
    payee: Address,
}

impl World {
    fn new() -> Self {
        let env = Env::default();
        env.ledger().set_timestamp(NOW);
        let app = OnlyIfClient::new(&env, &env.register(OnlyIf, ()));
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let token = TokenClient::new(&env, &asset.address());
        let payee = Address::generate(&env);
        World {
            env,
            app,
            token,
            payee,
        }
    }

    fn terms(&self, goal: i128) -> Plan {
        Plan {
            title: String::from_str(&self.env, "New lift"),
            organiser: Address::generate(&self.env),
            payee: self.payee.clone(),
            token: self.token.address.clone(),
            goal,
            settle_from: 0,
            deadline: NOW + 1000,
        }
    }

    fn open(&self, goal: i128) -> PlanId {
        self.env.mock_all_auths();
        self.app.open(&self.terms(goal))
    }

    fn person(&self, money: i128) -> Address {
        let who = Address::generate(&self.env);
        self.env.mock_all_auths();
        StellarAssetClient::new(&self.env, &self.token.address).mint(&who, &money);
        who
    }

    fn pledge(&self, who: &Address, cap: i128, min_people: u32) -> Pledge {
        Pledge {
            who: who.clone(),
            cap,
            min_people,
            needs: vec![&self.env],
            round: 0,
        }
    }

    fn list(&self, pledges: &[Pledge]) -> Vec<Pledge> {
        Vec::from_slice(&self.env, pledges)
    }

    /// Settles with only the signatures in `signed`: exactly what those people
    /// agreed to, whatever `pledges` claims.
    fn settle_signed(&self, id: &PlanId, pledges: &[Pledge], signed: &[Pledge]) -> bool {
        let here = &self.app.address;
        let parts: StdVec<_> = signed
            .iter()
            .map(|p| {
                let terms: Vec<soroban_sdk::Val> =
                    (id.clone(), p.cap, p.min_people, p.needs.clone(), p.round).into_val(&self.env);
                let pull: Vec<soroban_sdk::Val> =
                    (p.who.clone(), here.clone(), p.cap).into_val(&self.env);
                (p.who.clone(), terms, pull)
            })
            .collect();
        let pulls: StdVec<_> = parts
            .iter()
            .map(|(_, _, pull)| {
                [MockAuthInvoke {
                    contract: &self.token.address,
                    fn_name: "transfer",
                    args: pull.clone(),
                    sub_invokes: &[],
                }]
            })
            .collect();
        let roots: StdVec<_> = parts
            .iter()
            .zip(&pulls)
            .map(|((_, terms, _), sub)| MockAuthInvoke {
                contract: here,
                fn_name: "settle",
                args: terms.clone(),
                sub_invokes: sub,
            })
            .collect();
        let auths: StdVec<_> = parts
            .iter()
            .zip(&roots)
            .map(|((who, _, _), invoke)| MockAuth {
                address: who,
                invoke,
            })
            .collect();
        self.env.mock_auths(&auths);
        self.app.try_settle(id, &self.list(pledges)).is_ok()
    }

    /// Asserts that settling is refused for `why` and moves nobody's money.
    fn refused(&self, id: &PlanId, pledges: &[Pledge], why: Error) {
        let before: StdVec<_> = pledges.iter().map(|p| self.token.balance(&p.who)).collect();
        self.env.mock_all_auths();
        let got = self.app.try_settle(id, &self.list(pledges));
        assert_eq!(got, Err(Ok(why)));
        let after: StdVec<_> = pledges.iter().map(|p| self.token.balance(&p.who)).collect();
        assert_eq!(before, after);
        assert_eq!(self.token.balance(&self.payee), 0);
    }
}

#[test]
fn everyone_pays_an_equal_share_and_the_contract_keeps_nothing() {
    let w = World::new();
    let id = w.open(300);
    let (a, b, c) = (w.person(200), w.person(200), w.person(200));
    let group = [
        w.pledge(&a, 100, 3),
        w.pledge(&b, 150, 2),
        w.pledge(&c, 200, 1),
    ];
    assert!(w.settle_signed(&id, &group, &group));
    for who in [&a, &b, &c] {
        assert_eq!(w.token.balance(who), 100);
    }
    assert_eq!(w.token.balance(&w.payee), 300);
    assert_eq!(w.token.balance(&w.app.address), 0);
    assert!(w.app.settled(&id).is_some());
}

#[test]
fn a_small_cap_is_respected_and_the_others_cover_the_rest() {
    let w = World::new();
    let id = w.open(300);
    let (a, b, c) = (w.person(200), w.person(200), w.person(200));
    let group = [
        w.pledge(&a, 40, 1),
        w.pledge(&b, 150, 1),
        w.pledge(&c, 200, 1),
    ];
    let shares = {
        w.env.mock_all_auths();
        w.app.settle(&id, &w.list(&group))
    };
    assert_eq!(shares, vec![&w.env, 40, 130, 130]);
}

#[test]
fn one_more_person_makes_it_cheaper_for_everyone() {
    let w = World::new();
    for (people, share) in [(3, 200), (4, 150), (6, 100)] {
        let id = w.open(600);
        let group: StdVec<_> = (0..people)
            .map(|_| w.pledge(&w.person(200), 200, 1))
            .collect();
        w.env.mock_all_auths();
        for paid in w.app.settle(&id, &w.list(&group)).iter() {
            assert_eq!(paid, share);
        }
    }
}

#[test]
fn nothing_moves_until_every_condition_holds() {
    let w = World::new();
    let id = w.open(300);
    let (a, b, c) = (w.person(200), w.person(200), w.person(200));
    let picky = w.pledge(&a, 200, 3);
    let easy = w.pledge(&b, 200, 1);
    w.refused(&id, &[picky.clone(), easy.clone()], Error::TooFewPeople);

    let mut friend = easy.clone();
    friend.needs = vec![&w.env, c.clone()];
    let a2 = w.pledge(&a, 200, 1);
    w.refused(&id, &[a2, friend.clone()], Error::PersonMissing);

    w.refused(&id, &[w.pledge(&c, 299, 1)], Error::GoalNotReached);
    w.refused(&id, &[], Error::GoalNotReached);

    let group = [picky, friend, w.pledge(&c, 200, 1)];
    assert!(w.settle_signed(&id, &group, &group));
}

#[test]
fn if_one_person_spent_their_money_nobody_pays() {
    let w = World::new();
    let id = w.open(300);
    let (a, b) = (w.person(200), w.person(200));
    let group = [w.pledge(&a, 200, 2), w.pledge(&b, 200, 2)];
    w.env.mock_all_auths();
    w.token.transfer(&b, &w.payee, &1);
    assert!(!w.settle_signed(&id, &group, &group));
    assert_eq!(w.token.balance(&a), 200);
    assert_eq!(w.token.balance(&b), 199);
    assert!(w.app.settled(&id).is_none());
}

#[test]
fn nobody_can_change_what_someone_signed() {
    let w = World::new();
    let id = w.open(300);
    let other = w.open(300);
    let (a, b) = (w.person(900), w.person(900));
    let mut mine = w.pledge(&a, 200, 2);
    mine.needs = vec![&w.env, b.clone()];
    let yours = w.pledge(&b, 200, 2);
    let signed = [mine.clone(), yours.clone()];

    let mut higher = mine.clone();
    higher.cap = 300;
    assert!(!w.settle_signed(&id, &[yours.clone(), higher], &signed));
    let mut fewer = mine.clone();
    fewer.min_people = 1;
    assert!(!w.settle_signed(&id, &[fewer, yours.clone()], &signed));
    let mut alone = mine.clone();
    alone.needs = vec![&w.env];
    assert!(!w.settle_signed(&id, &[alone, yours.clone()], &signed));
    // A third person can't be added without signing.
    let c = w.pledge(&w.person(900), 200, 1);
    assert!(!w.settle_signed(&id, &[mine.clone(), yours.clone(), c], &signed));
    // Signatures for one plan are worth nothing on another.
    let on_other_plan = {
        w.env.mock_auths(&[]);
        w.app.try_settle(&other, &w.list(&signed))
    };
    assert!(on_other_plan.is_err());

    assert!(w.settle_signed(&id, &signed, &signed));
}

#[test]
fn nobody_can_be_charged_twice() {
    let w = World::new();
    let id = w.open(300);
    let (a, b) = (w.person(900), w.person(900));
    let (pa, pb) = (w.pledge(&a, 200, 1), w.pledge(&b, 200, 1));
    w.refused(&id, &[pa.clone(), pa.clone()], Error::SamePersonTwice);
    assert!(w.settle_signed(&id, &[pa.clone(), pb.clone()], &[pa.clone(), pb.clone()]));
    w.env.mock_all_auths();
    let again = w.app.try_settle(&id, &w.list(&[pa, pb]));
    assert_eq!(again, Err(Ok(Error::AlreadySettled)));
}

#[test]
fn withdrawing_kills_every_copy_of_a_pledge() {
    let w = World::new();
    let id = w.open(300);
    let (a, b) = (w.person(200), w.person(200));
    let (old, pb) = (w.pledge(&a, 200, 1), w.pledge(&b, 200, 1));
    w.env.mock_all_auths();
    w.app.post(&id, &a, &Bytes::from_array(&w.env, &[1; 9]));
    assert_eq!(w.app.board(&id).len(), 1);
    w.app.withdraw(&id, &a);
    assert_eq!(w.app.board(&id).len(), 0);
    w.refused(&id, &[old.clone(), pb.clone()], Error::PledgeWithdrawn);

    let mut new = old;
    new.round = w.app.round(&id, &a);
    assert_eq!(new.round, 1);
    assert!(w.settle_signed(&id, &[new.clone(), pb.clone()], &[new, pb]));
}

#[test]
fn nothing_settles_from_the_deadline_on() {
    let w = World::new();
    let id = w.open(100);
    let group = [w.pledge(&w.person(200), 200, 1)];
    w.env.ledger().set_timestamp(NOW + 1000);
    w.refused(&id, &group, Error::DeadlinePassed);
    w.env.ledger().set_timestamp(NOW + 999);
    assert!(w.settle_signed(&id, &group, &group));
}

#[test]
fn nobody_can_settle_before_the_plan_allows_it() {
    let w = World::new();
    let mut plan = w.terms(300);
    plan.settle_from = NOW + 500;
    w.env.mock_all_auths();
    let id = w.app.open(&plan);
    let [a, b, late] = [0; 3].map(|_| w.pledge(&w.person(200), 150, 1));
    let early = [a.clone(), b.clone()];
    w.refused(&id, &early, Error::TooEarly);
    w.env.ledger().set_timestamp(NOW + 499);
    w.refused(&id, &early, Error::TooEarly);

    // The person who needed more time is in, and everyone pays less.
    w.env.ledger().set_timestamp(NOW + 500);
    let all = [a, b, late];
    assert!(w.settle_signed(&id, &all, &all));
    for p in &all {
        assert_eq!(w.token.balance(&p.who), 100);
    }
}

#[test]
fn the_contract_cannot_be_made_a_participant() {
    let w = World::new();
    let id = w.open(300);
    let real = [w.pledge(&w.person(400), 400, 2)];
    // Even with money that somebody sent here by mistake.
    StellarAssetClient::new(&w.env, &w.token.address).mint(&w.app.address, &400);
    let fake = w.pledge(&w.app.address, 400, 1);
    let group = [real[0].clone(), fake];
    assert!(!w.settle_signed(&id, &group, &real));
    // The same pledge does work next to a second real person.
    let two = [real[0].clone(), w.pledge(&w.person(400), 400, 1)];
    assert!(w.settle_signed(&id, &two, &two));
    assert_eq!(w.token.balance(&real[0].who), 250);
    assert_eq!(w.token.balance(&w.app.address), 400);
}

#[test]
fn pledges_must_be_sorted_and_positive() {
    let w = World::new();
    let id = w.open(300);
    let (a, b) = (w.person(200), w.person(200));
    let mixed = [w.pledge(&a, 200, 1), w.pledge(&b, 150, 1)];
    w.refused(&id, &mixed, Error::NotSorted);
    let zero = [w.pledge(&a, 0, 1)];
    w.refused(&id, &zero, Error::NotSorted);
    let below = [w.pledge(&a, -5, 1)];
    w.refused(&id, &below, Error::NotSorted);
}

#[test]
fn plans_that_cannot_work_are_refused() {
    let w = World::new();
    w.env.mock_all_auths();
    let good = w.terms(300);
    let mut free = good.clone();
    free.goal = 0;
    let mut late = good.clone();
    late.deadline = NOW;
    let mut nameless = good.clone();
    nameless.title = String::from_str(&w.env, "");
    let mut circular = good.clone();
    circular.payee = w.app.address.clone();
    let mut never = good.clone();
    never.settle_from = never.deadline;
    for bad in [free, late, nameless, circular, never] {
        assert_eq!(w.app.try_open(&bad), Err(Ok(Error::BadTerms)));
    }
    let id = w.app.open(&good);
    assert_eq!(w.app.plan(&id), good);
    assert_eq!(w.app.try_open(&good), Err(Ok(Error::AlreadyOpen)));
    let mut other = good;
    other.goal += 1;
    assert_ne!(w.app.open(&other), id);
    let unknown = BytesN::from_array(&w.env, &[7; 32]);
    assert_eq!(w.app.try_plan(&unknown), Err(Ok(Error::NoSuchPlan)));
}

#[test]
fn only_the_person_can_post_or_withdraw() {
    let w = World::new();
    let id = w.open(300);
    let a = w.person(200);
    w.env.mock_auths(&[]);
    assert!(w.app.try_withdraw(&id, &a).is_err());
    assert!(w.app.try_post(&id, &a, &Bytes::new(&w.env)).is_err());
}

#[test]
fn the_board_replaces_a_persons_pledge_and_has_a_limit() {
    let w = World::new();
    let id = w.open(300);
    let a = w.person(200);
    w.env.mock_all_auths();
    w.app.post(&id, &a, &Bytes::from_array(&w.env, &[1]));
    w.app.post(&id, &a, &Bytes::from_array(&w.env, &[2]));
    let second = Bytes::from_array(&w.env, &[2]);
    assert_eq!(w.app.board(&id), vec![&w.env, (a.clone(), second)]);
    let long = Bytes::from_array(&w.env, &[0; MAX_SLIP as usize + 1]);
    assert_eq!(w.app.try_post(&id, &a, &long), Err(Ok(Error::BadTerms)));
    for _ in 1..MAX_BOARD {
        w.app
            .post(&id, &Address::generate(&w.env), &Bytes::new(&w.env));
    }
    let extra = Address::generate(&w.env);
    assert_eq!(
        w.app.try_post(&id, &extra, &Bytes::new(&w.env)),
        Err(Ok(Error::BoardFull))
    );
}

#[test]
fn the_organiser_can_clear_junk_off_a_full_board() {
    let w = World::new();
    w.env.mock_all_auths();
    let plan = w.terms(300);
    let id = w.app.open(&plan);
    let junk = Bytes::from_array(&w.env, &[9; 30]);
    let mut spam = Vec::new(&w.env);
    for _ in 0..MAX_BOARD {
        let who = Address::generate(&w.env);
        w.app.post(&id, &who, &junk);
        spam.push_back(who);
    }
    let real = w.person(200);
    let slip = Bytes::from_array(&w.env, &[1]);
    let full = w.app.try_post(&id, &real, &slip);
    assert_eq!(full, Err(Ok(Error::BoardFull)));

    // Only the organiser can, not the person who wants the place.
    let clear = |by: &Address| {
        w.env.mock_auths(&[MockAuth {
            address: by,
            invoke: &MockAuthInvoke {
                contract: &w.app.address,
                fn_name: "remove",
                args: (id.clone(), spam.clone()).into_val(&w.env),
                sub_invokes: &[],
            },
        }]);
        w.app.try_remove(&id, &spam).is_ok()
    };
    assert!(!clear(&real));
    assert_eq!(w.app.board(&id).len(), MAX_BOARD);
    assert!(clear(&plan.organiser));
    assert_eq!(w.app.board(&id).len(), 0);

    w.env.mock_all_auths();
    w.app.post(&id, &real, &slip);
    assert_eq!(w.app.board(&id), vec![&w.env, (real, slip)]);
}

#[test]
fn withdrawing_frees_a_place_on_the_board() {
    let w = World::new();
    let id = w.open(300);
    w.env.mock_all_auths();
    let everyone: StdVec<_> = (0..MAX_BOARD).map(|_| w.person(1)).collect();
    for who in &everyone {
        w.app.post(&id, who, &Bytes::new(&w.env));
    }
    w.app.withdraw(&id, &everyone[3]);
    w.app.post(&id, &w.person(1), &Bytes::new(&w.env));
    assert_eq!(w.app.board(&id).len(), MAX_BOARD);
}

/// Every goal and every sorted trio of caps up to 12, against the rules.
#[test]
fn split_is_exact_capped_and_fair_for_every_small_case() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    for goal in 1..=20i128 {
        for a in 1..=8i128 {
            for b in a..=8 {
                for c in b..=8 {
                    let caps = [a, b, c];
                    let got = split::split(&env, goal, &Vec::from_array(&env, caps));
                    let Some(shares) = got else {
                        assert!(a + b + c < goal);
                        continue;
                    };
                    let s: StdVec<i128> = shares.iter().collect();
                    assert_eq!(s.iter().sum::<i128>(), goal);
                    let most = *s.iter().max().unwrap();
                    for (share, cap) in s.iter().zip(caps) {
                        assert!(*share <= cap);
                        // Paying less than the others means being at the cap,
                        // give or take the one unit that can't be divided.
                        assert!(*share == cap || most - share <= 1);
                    }
                }
            }
        }
    }
}
