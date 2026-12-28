# OnlyIf

**Share a cost on your own conditions. Nobody pays until everyone's conditions are met, and nobody holds the money.**

[Try it](https://onlyif-sand.vercel.app): real testnet transactions in about half a minute, no wallet or sign-up.

![Five neighbours have signed, but their conditions don't fit together, so their shutters are down](docs/waiting.png)

## The problem

The lift in a building breaks. Most neighbours would pay, but each has a condition: *"only if at least five of us do"*, *"only if Ana does"*, *"not more than 200"*. So everyone waits for everyone else. The usual fix is that one person collects the money first, and then the others have to trust that person, chase the last two, and get refunds if it falls through.

It's the same for a shared boiler, a minimum order from a supplier, a pitch that needs ten players, or five studios buying one machine.

**Who it's for:** anyone who has to get a small group to pay for one thing together, starting with the person who looks after an apartment building.

## How it works

1. Someone starts a plan: what it costs, who gets paid, and by when.
2. Each person signs a **pledge**: *"up to 200, only if at least 5 people join, and only if Ana does."* The money stays in their account. Signing sends nothing and costs nothing.
3. When a group's conditions all fit together, **anyone** can settle. One transaction charges everybody, pays the bill and splits it evenly, with nobody above their own limit. If one person can't pay, nobody does.

The more people join, the less each one pays. In the demo Ana offers up to 250 and pays 162.50.

### Why Stellar

A Soroban contract can ask for `require_auth_for_args`: each person approves only the part of a call that concerns them. So a pledge is one signed authorization entry holding that person's own terms and one exact transfer. It works with any Stellar asset, needs no allowance or deposit, no fee from the signer, and no contact with the other signers. Later, one transaction carries all the entries, and the network checks every signature, uses each one only once, and undoes everything if any part fails.

On chains with one signer per transaction, this usually takes a deposit into an escrow contract, or a spending approval that stays open.

### What the contract does

[`contract/src/lib.rs`](contract/src/lib.rs) never holds money between transactions.

| Function | |
| --- | --- |
| `open` | Starts a plan. Its ID is the hash of its terms, so signing for a plan means signing for all of them. |
| `settle` | Checks every person's conditions, pulls each limit, pays the goal and returns what wasn't needed, all in one call. |
| `withdraw` | Cancels every pledge you signed for a plan, including copies other people kept. |
| `post`, `board` | A noticeboard for signed pledges, so there's no server. `settle` never trusts it. |

Finding *which* people can go ahead is a puzzle, because one person leaving can knock out others. [`web/src/group.js`](web/src/group.js) starts with everyone and removes whoever's conditions fail, until nothing changes. A bigger group never breaks a condition, so there is exactly one largest group. A test compares the answer with every possible group in 3,000 random cases.

## See it for yourself

Contract on testnet: [`CCVHREOKSX4NX4EFX45V362FTZJGJW2NA3SG5NXVHVKHYHP6WI3JE7SR`](https://stellar.expert/explorer/testnet/contract/CCVHREOKSX4NX4EFX45V362FTZJGJW2NA3SG5NXVHVKHYHP6WI3JE7SR)

| What | Transaction |
| --- | --- |
| Four separate signatures, one settlement | [14b2c99b…](https://stellar.expert/explorer/testnet/tx/14b2c99bce317caf819c3f8bd0178e52953fe0f433c145875d53391fe084938d) |
| One person spent their money after signing: it failed and nobody was charged | [6e0049f1…](https://stellar.expert/explorer/testnet/tx/6e0049f10ec6562792c7e89342bc7a01c73cefc8c38c31ceb8557a1598223cd6) |
| A pledge withdrawn, which makes the old signature useless | [0e6db113…](https://stellar.expert/explorer/testnet/tx/0e6db113147e1238c08c26bac60418814aa72a34294b076914995089fb150328) |
| 40 people settled at once, for a fee of 0.04 XLM | [f211f971…](https://stellar.expert/explorer/testnet/tx/f211f971cd6fd645799b6dcc03afbc925e16a616ff13da054a64e2e9fd8c333e) |

## How to run it

You need Node 20 or newer. There are no environment variables, keys or accounts to set up.

```sh
git clone https://github.com/bardhojorgo22-beep/onlyif
cd onlyif/web
npm ci
npm start
```

Open the address it prints. The site uses the contract above.

| In `web/` | |
| --- | --- |
| `npm test` | Tests for the group finder and the split |
| `npm run prove` | The whole thing on testnet with new accounts, including everything that must be refused. About 40 seconds. |
| `npm run capacity` | Measures the largest group that fits in one transaction |
| `npm run deploy` | Puts your own copy of the contract on testnet and points the site at it |

The contract needs [Rust](https://rustup.rs). The compiled file is in the repo, so this is only for checking or changing it:

```sh
cd contract
cargo test
stellar contract build --out-dir ../web/wasm   # needs the Stellar CLI 30+
```

## Limits

- **Unaudited and testnet only.** Don't use it with real money.
- **A pledge is not a guarantee.** Someone can spend their money or withdraw before the plan settles. Then nobody pays, and the group is short one person. That's the price of not taking deposits.
- **40 people at most.** Stellar allows 16 KB of events per transaction. 40 settled and 41 failed ([how I found out](DEVLOG.md)).
- **You need your full limit in your account** when it settles, even though the unused part comes back in the same transaction.
- **Whoever settles picks the group.** They could leave someone out, but can't charge anyone beyond what they signed.
- **"At least 5 people" counts accounts, not humans.** One person could sign with several. Naming a neighbour, or setting a low limit, is a stronger condition.
- **Names on a plan are whatever people typed.** The site keeps a test key in your browser. It doesn't connect to wallets yet.
- The RPC server keeps transactions for a limited time, so old plans show that they were paid but not by whom.

## Also out there

Escrow and pot projects for groups exist on Stellar, such as [Headcount](https://github.com/kyisaiah47/headcount) and [Stellar Bazaar](https://github.com/Stellar-Bazaar/stellar-bazaar-core). They collect the money first. The idea of pledges that only count if enough others join is older than blockchains: economists call it an assurance contract.

Built during Stellar Hacks: Full Orbit with AI coding tools (Claude Code); Joani directs the project. [DEVLOG.md](DEVLOG.md) has the real commands and output, dead ends included.

[MIT license](LICENSE). Uses [soroban-sdk](https://github.com/stellar/rs-soroban-sdk) and [js-stellar-sdk](https://github.com/stellar/js-stellar-sdk) (Apache 2.0), [Vite](https://vite.dev) (MIT) and the [Familjen Grotesk](https://github.com/Familjen/Familjen-Grotesk) font (OFL).
