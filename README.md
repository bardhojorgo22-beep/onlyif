# OnlyIf

**Share a cost on your own conditions. Nobody pays until everyone's conditions are met, and nobody holds the money.**

**[Open the live demo](https://onlyif-sand.vercel.app)**: real testnet transactions with test euros, no wallet or sign-up.

**[Watch the 65-second video](https://youtu.be/C0vPx6BDN_w)**, recorded on the live site.

## Check it in 1 minute

1. Open the [demo](https://onlyif-sand.vercel.app) and press **Bring in the neighbours**. Five people sign, each on their own conditions.
2. Press **Try to charge them anyway**. The contract refuses, because the conditions don't fit together yet.
3. Press **Add my signature**, **Sign my pledge**, then **Charge everyone now**. One transaction charges all six and pays the bill.
4. Press **Ben spends his money after signing**. The whole transaction fails, so nobody pays.

Similar cases on Stellar's testnet, from an earlier run:

- [Four signatures, one settlement](https://stellar.expert/explorer/testnet/tx/c5e238b4b352ac36533ef564f4176a2d6819b2ddea9ff02fde7fe23a9685348f)
- [One person couldn't pay, so nobody did](https://stellar.expert/explorer/testnet/tx/0417ca4c82cff15607f7aba7e39b9587e3f8441272bc2f301904549370c458e7)
- [A pledge withdrawn, so its signature stops working](https://stellar.expert/explorer/testnet/tx/306511a6ebca3419ff7a6848a4cc64546b98967634f3820eeefbfc1af958b37b)

![Five neighbours have signed, but their conditions don't fit together, so their shutters are down](docs/waiting.png)

## The problem

The lift in a building breaks. Most neighbours would pay, but each has a condition: *"only if at least five of us do"*, *"only if Ana does"*, *"not more than €200"*. So everyone waits for everyone else. The usual fix is that one person collects the money first, and then the others have to trust that person, chase the last two, and get refunds if it falls through.

It's the same for a shared boiler, a minimum order from a supplier, a pitch that needs ten players, or five studios buying one machine.

### The problem is real

- **Serbia, 2024:** some residents refused to pay another €200 per flat for a lift repair, [according to one resident's anonymous post](https://biznis.kurir.rs/info-biz/9521131/upravnik-zgrade-u-srbiji-od-stanara-trazio-po-200-evra-za-popravku-lifta).
- **Spain, 2017:** €1,601 million in unpaid community fees, [according to the property administrators' council](https://cgcafe.org/wp-content/uploads/2025/02/Badexcug-Comunidades-de-Propietarios_BCP_Nota-de-Prensa_05122024.pdf).

**Who it's for first:** small groups that already hold stablecoins and share a bill, such as a remote team or a co-op. They have wallets and digital euros or dollars, so nothing else has to exist first. **Later:** neighbours like the ones above, once moving euros between a bank and Stellar is easy.

## All the transactions

Contract on testnet: [`CDU3CMDT5VNYHKQ7XSD3YSABXPZF52X5GBBPSLTTPQ3B3BHKCPVJBXWR`](https://stellar.expert/explorer/testnet/contract/CDU3CMDT5VNYHKQ7XSD3YSABXPZF52X5GBBPSLTTPQ3B3BHKCPVJBXWR)

| What | Transaction |
| --- | --- |
| Four separate signatures, one settlement | [c5e238b4…](https://stellar.expert/explorer/testnet/tx/c5e238b4b352ac36533ef564f4176a2d6819b2ddea9ff02fde7fe23a9685348f) |
| One person spent their money after signing: it failed and nobody was charged | [0417ca4c…](https://stellar.expert/explorer/testnet/tx/0417ca4c82cff15607f7aba7e39b9587e3f8441272bc2f301904549370c458e7) |
| Someone tried to settle before the plan's start time: refused | [4f7b4d3d…](https://stellar.expert/explorer/testnet/tx/4f7b4d3dd55f018e4d242986f25dc4f19d162981dd4df53bdcc2db70b4486adc) |
| A pledge withdrawn, which makes the old signature useless | [306511a6…](https://stellar.expert/explorer/testnet/tx/306511a6ebca3419ff7a6848a4cc64546b98967634f3820eeefbfc1af958b37b) |
| The organiser cleared 99 junk entries off a full board | [3d416f64…](https://stellar.expert/explorer/testnet/tx/3d416f6425794990c6f612e8c45200781f31e0599df1ef4686c3b5d9866c7139) |
| 31 people settled at once, for a fee of 0.033 XLM | [8ae7619e…](https://stellar.expert/explorer/testnet/tx/8ae7619eaa887a547078eab441529a9855ba26b843612e063db97975d50a61af) |
| Three test accounts split 12 of Circle's testnet EURC | [683271e7…](https://stellar.expert/explorer/testnet/tx/683271e766fb5afdfc2f0297d3f64e7ace144dd6ae5c899246655c4a6ab1f3ab) |

`npm run prove` makes the first four again with new accounts, and `npm run board` the fifth. The money is a test euro: an ordinary Stellar asset that a [small contract](testmoney/src/lib.rs) gives to anyone who asks.

![All six conditions hold, so everyone has paid at once and the lift is up](docs/settled.png)

## How it works

1. Someone starts a plan: what it costs, who gets paid, and by when. They can also give people time to join before anyone may settle it.
2. Each person signs a **pledge**: *"up to €200, only if at least 5 people join, and only if Ana does."* The money stays in their account. Signing itself sends nothing and costs nothing.
3. Once the plan's start time has passed and a group's conditions fit together, **anyone** can settle. One transaction charges everybody, pays the bill and splits it as evenly as people's limits allow. If one person can't pay, nobody does.

When more people join, nobody pays more and some pay less. In the demo Ana offers up to €250 and pays €162.50.

### Why Stellar

A Soroban contract can ask for `require_auth_for_args`: each person approves only the part of a call that concerns them. So a pledge is one signed authorization entry holding that person's own terms and one exact transfer. It works with Stellar assets that the contract is allowed to hold, needs no allowance or deposit, no network fee for the signature, and no contact with the other signers. Later, one transaction carries all the entries, and the network checks every signature, uses each one only once, and undoes everything if any part fails.

Other chains can get close. Ethereum has signed one-off transfers, but only in tokens that build them in (EIP-3009), or through a helper contract that each person approves first (Permit2). On Stellar this is part of the network, and one signature covers both the person's conditions and the transfer.

### What the contract does

[`contract/src/lib.rs`](contract/src/lib.rs) never holds money between transactions.

| Function | |
| --- | --- |
| `open` | Starts a plan. Its ID is the hash of its terms, so signing for a plan means signing for all of them. |
| `settle` | Refuses before the plan's start time and after its deadline. Then it checks every person's conditions, pulls each limit, pays the goal and returns what wasn't needed, all in one call. |
| `withdraw` | Cancels every pledge you signed for a plan, including copies other people kept. |
| `post`, `board` | A noticeboard for signed pledges, so the project runs no server of its own. `settle` never trusts it. |
| `remove` | Lets the organiser take anyone's entry off the board. |

Finding *which* people can go ahead is a puzzle, because one person leaving can knock out others. [`web/src/group.js`](web/src/group.js) starts with everyone and removes whoever's conditions fail, until nothing changes. A bigger group never breaks a condition, so there is exactly one largest group. A test compares the answer with every possible group in 3,000 random cases.

## What real neighbours would need

This works on testnet today. For a real building, this is what's there and what's missing:

- **Real euros: the asset exists.** Circle issues [EURC on Stellar](https://developers.circle.com/stablecoins/eurc-contract-addresses), and the contract takes any Stellar asset it's allowed to hold, so the contract needs no change. The site would need a setting, and a step where each person's account agrees to hold EURC. With a script, three test accounts have [settled a plan in Circle's testnet EURC](https://stellar.expert/explorer/testnet/tx/683271e766fb5afdfc2f0297d3f64e7ace144dd6ae5c899246655c4a6ab1f3ab). The website itself still uses only test euros. Its issuer can freeze an account, and then that person's payment would fail and the group wouldn't settle.
- **Their own wallet: started.** By default the site makes a test key in the browser. On a plan's page you can sign with [Varial](https://varialwallet.com) instead, the wallet that used to be called Freighter: it approves each step (getting test euros, cancelling any older pledge, the new pledge, and posting it), and the browser's test account pays the fees. I built this from the wallet's source and tested it against a stand-in, **not yet with the real extension**. It uses the older package, `@stellar/freighter-api`, which still gets fixes. The new one is `@stellar/varial-sdk`. A wallet also shows a pledge as contract data, and real people would need it in plain words.
- **Getting euros in and out: missing.** Neighbours have bank accounts, and so does the lift company. They'd need a service that changes bank euros to EURC and back.
- **An audit** of the contract, before any real money.

That's why the first users would be groups who already hold stablecoins: they can skip the third point.

## How to run it

You need Node 22.12 or newer. There are no environment variables, keys or accounts to set up.

```sh
git clone https://github.com/bardhojorgo22-beep/onlyif
cd onlyif/web
npm ci
npm start
```

Open the address it prints. The site uses the contract above.

| In `web/` | |
| --- | --- |
| `npm test` | Tests for the group finder, the split, the junk filter, lost connections and wallet signing |
| `npm run prove` | The whole thing on testnet with new accounts, including the main refusals. About a minute. |
| `npm run browser` | Clicks through the whole site in Chromium, Firefox and WebKit. Needs `npx playwright install` first. About 3 minutes. |
| `npm run board` | Floods a plan's noticeboard with junk and clears it. About a minute. |
| `npm run capacity` | Measures the largest group that fits in one transaction |
| `npm run eurc` | Settles a plan in Circle's EURC on testnet. It prints an address, and someone has to get test EURC for it from [Circle's faucet](https://faucet.circle.com) first. |
| `npm run deploy` | Puts your own copy of the contracts on testnet and points the site at it |

The contract needs [Rust](https://rustup.rs). The compiled file is in the repo, and GitHub rebuilds it from this source on every push to check that it's the same. So this is only for checking or changing it:

```sh
cd contract        # the same works in testmoney/
cargo test
stellar contract build --out-dir ../web/wasm   # needs the Stellar CLI 30+
```

## Limits

- **Unaudited and testnet only.** Don't use it with real money.
- **A pledge is not a guarantee.** Someone can spend their money or withdraw before the plan settles. Then nobody pays, and the group is short one person. That's the price of not taking deposits.
- **About 30 people at most.** Stellar allows 16 KB of events per transaction. In test euros 31 people settled and 32 failed, so the site stops at 30 ([how this was found](DEVLOG.md)). If more join, it leaves out the lowest limits that nobody depends on. A pledge can name up to five people.
- **You need your full limit in your account** when it settles, even though the unused part comes back in the same transaction.
- **Whoever settles picks the group.** From the plan's start time on, the first group that fits can settle, even if it leaves out someone who joined. The others then pay more, but never beyond what they signed. The start time gives people a chance to join; it doesn't guarantee a place.
- **The noticeboard can be spammed.** It has 100 places and anyone can post for a small network fee. The site ignores anything that isn't a valid pledge, and the organiser can clear entries, but a stubborn spammer can fill it again. The organiser can also take a real pledge off. Neither can move money, and a pledge still works if it's sent to the group another way, though the site has no button for that.
- **"At least 5 people" counts accounts, not humans.** One person could sign with several. Naming a neighbour, or setting a low limit, is a stronger condition.
- **Names on a plan are whatever people typed.** Someone could call themselves Ana. Unless you use a wallet, the site keeps a test key in your browser.
- **Not tried on a real phone.** It's tested in Chromium, Firefox and WebKit on a computer, down to 320 pixels wide (`npm run browser`).
- The RPC server keeps transactions for a limited time, so old plans show that they were paid but not by whom.

## Also out there

- [Kickstarter](https://help.kickstarter.com/hc/en-us/articles/115005126434) already charges people only if a goal is met. There the condition is the same for everyone: the total.
- [Ripple](https://github.com/Faadil1/ripple), also on Stellar, settles commitments that depend on each other in one transaction, and its conditions can be richer than these. It puts the money in escrow first. OnlyIf takes no deposit.
- Putting several people's signed authorizations into one transaction is a documented Stellar pattern, shown in the [atomic multiswap example](https://github.com/stellar/soroban-examples/tree/main/atomic_multiswap). What's added here is the use: personal conditions for a group payment.

Escrow and pot projects for groups exist on Stellar, such as [Headcount](https://github.com/kyisaiah47/headcount) and [Stellar Bazaar](https://github.com/Stellar-Bazaar/stellar-bazaar-core). They collect the money first. The idea of pledges that only count if enough others join is older than blockchains: economists call it an assurance contract.

Built during Stellar Hacks: Full Orbit with AI coding tools (Claude Code); Joani directs the project. [DEVLOG.md](DEVLOG.md) has the real commands and output, dead ends included.

[MIT license](LICENSE). Uses [soroban-sdk](https://github.com/stellar/rs-soroban-sdk), [js-stellar-sdk](https://github.com/stellar/js-stellar-sdk) and [freighter-api](https://github.com/stellar/freighter) (Apache 2.0), [Vite](https://vite.dev) (MIT) and the [Familjen Grotesk](https://fonts.google.com/specimen/Familjen+Grotesk) font (OFL).
