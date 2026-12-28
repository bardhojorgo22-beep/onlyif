//! A tap for test euros, so visitors can try OnlyIf in a currency they know.
//! Testnet only: it gives money to anyone who asks. OnlyIf doesn't depend on it.
#![no_std]

use soroban_sdk::{
    contract, contractimpl, symbol_short, token::StellarAssetClient, Address, Env, Symbol, Vec,
};

const TOKEN: Symbol = symbol_short!("token");
/// 1,000 euros: Stellar assets have seven decimals.
pub const FULL: i128 = 1_000 * 10_000_000;

#[contract]
pub struct TestMoney;

#[contractimpl]
impl TestMoney {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&TOKEN, &token);
    }

    /// Lets each account hold test euros and tops it up to 1,000.
    pub fn fill(env: Env, people: Vec<Address>) {
        let max = env.storage().max_ttl();
        env.storage().instance().extend_ttl(max / 2, max);
        let token: Address = env.storage().instance().get(&TOKEN).unwrap();
        let token = StellarAssetClient::new(&env, &token);
        for who in people.iter() {
            who.require_auth();
            token.trust(&who);
            let missing = FULL - token.balance(&who);
            if missing > 0 {
                token.mint(&who, &missing);
            }
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, vec};

    #[test]
    fn tops_up_to_a_thousand_and_no_further() {
        let env = Env::default();
        env.mock_all_auths();
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let app = TestMoneyClient::new(&env, &env.register(TestMoney, (asset.address(),)));
        let token = StellarAssetClient::new(&env, &asset.address());
        token.set_admin(&app.address);
        let (a, b) = (Address::generate(&env), Address::generate(&env));
        app.fill(&vec![&env, a.clone(), b.clone()]);
        assert_eq!((token.balance(&a), token.balance(&b)), (FULL, FULL));
        token.transfer(&a, &b, &300);
        app.fill(&vec![&env, a.clone(), b.clone()]);
        assert_eq!((token.balance(&a), token.balance(&b)), (FULL, FULL + 300));
    }
}
