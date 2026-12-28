//! Who pays what: an equal split that never asks anyone for more than their cap.

use soroban_sdk::{Env, Vec};

/// Splits `goal` between people whose caps are listed from smallest to largest.
///
/// Everyone pays the same, except people whose cap is below that: they pay
/// their cap and the rest is shared equally by the others. The shares add up to
/// `goal` exactly. Returns `None` if the caps don't reach it.
///
/// Going from the smallest cap up is what makes one pass enough. Whoever comes
/// next has at least as much room as everyone before, so what a small cap
/// leaves over always fits further on.
pub fn split(env: &Env, goal: i128, caps: &Vec<i128>) -> Option<Vec<i128>> {
    let mut shares = Vec::new(env);
    let mut rest = goal;
    let mut people = i128::from(caps.len());
    for cap in caps.iter() {
        let share = cap.min(rest / people);
        shares.push_back(share);
        rest -= share;
        people -= 1;
    }
    (rest == 0).then_some(shares)
}
