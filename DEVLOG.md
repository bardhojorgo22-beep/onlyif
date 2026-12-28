# Devlog

Real commands and real output, trimmed. Times are Tirana (UTC+1).

## 28 Dec: choosing the idea

- First idea: hand over an account after long silence, with pre-authorized
  transactions and `minSeqAge`. GitHub search found
  [Riktha](https://github.com/Sam-Rytech/riktha), which already does exactly
  that and does it well. Dropped.
- Second: tools for contracts that share one executable (CAP-85). The search
  found at least five. Dropped.
- Third: people sign *conditional* pledges, no money moves, and one transaction
  settles everyone. Searches for assurance contracts, conditional pledges,
  crowdfunding without escrow and splitting a cost found pots and escrows, but
  nothing with conditions and no deposit. That is what those searches showed,
  not proof that nobody has done it.

## 28 Dec: the hard part, on testnet

`npm run prove`: four accounts sign separately, one transaction charges them.

```
ok   refused: three people when Ana wants four          contract error 7
ok   refused: Ben without Ana                           contract error 8
ok   refused: caps below the goal                       contract error 9
ok   refused: the same person twice                     contract error 6
ok   refused: Dan’s cap raised after he signed          Error(Auth, InvalidAction)
settled in one transaction:
  Ana -275, Ben -250, Cleo -275, Dan -100, Payee +900 XLM
ok   Ben spent his money after signing: the transaction failed on the ledger and Ana kept hers
```

- Settled: [30c5c558…](https://stellar.expert/explorer/testnet/tx/30c5c558567a7c14295f3f43943b3f2bbab17ddf5719a9d6ae197dafb295d38d)
- Failed on the ledger, nobody charged: [b67d4ad8…](https://stellar.expert/explorer/testnet/tx/b67d4ad8c2bc32372263eb6614b46b4c707fea7a0769baf421ae34805e840d0a)

## 28 Dec: how many people fit in one transaction

Simulation said 100 people fit. The network disagreed: a real settlement of 98
[failed](https://stellar.expert/explorer/testnet/tx/cfb2ac79c459b485a77f3c31d9dba07b7b48532ed8bb718e39dc9e39fc9f4a1a)
with `resource_limit_exceeded`, and so did 60 and 40. The diagnostics showed
16,544 bytes of events. The network's limit is 16,384 per transaction, and the
simulation doesn't check it.

Every person causes two transfer events (their cap comes in, the unused part
goes back), and my own `Settled` event repeated all the names and amounts. I cut
that event down to a count.

| | Largest group that settled |
| --- | --- |
| Before | 30 (40 failed, sizes between not tried) |
| After | [40](https://stellar.expert/explorer/testnet/tx/ac578c58ae469c3b38f40528b95daab77aff2e19b6185f3f78eb1ccf1d30d1e3) (41 failed), fee 0.057 XLM |

## 28 Dec: two bugs that only showed with two visitors at once

I ran the demo in two browsers at the same moment.

- **One visitor's plan was refused.** Plans were numbered with a counter. Two
  plans opened in the same ledger both expected the same number, and the second
  one then touched storage it hadn't declared, so the network rejected it. Plans
  are now named by the hash of their terms. That also means a signature covers
  the whole plan, not just a number.
- **A wrong explanation.** The page said "someone withdrew" when a person was
  really out of money. The token contract's error 10 and mine had the same
  number. Mine now start at 101.

Both fixed, contract redeployed, demo replayed in two browsers plus a shared
plan at the same time: all passed, no console errors.

The plan's name got longer, so I measured the group size again:
[40 settled](https://stellar.expert/explorer/testnet/tx/f211f971cd6fd645799b6dcc03afbc925e16a616ff13da054a64e2e9fd8c333e),
[41 failed](https://stellar.expert/explorer/testnet/tx/eb8474546fd31557cfb3e4b3519af2020db15e1cd09e8dffda480abe19a08946).

## 28 Dec: euros instead of XLM, and a limit that was wrong

Nobody thinks of a lift repair in XLM, so the site now uses a test euro. It is an
ordinary Stellar asset, and a small contract (`testmoney/`) hands it out.

The first try failed: the site still opened plans in XLM through a default value,
while the pledges were signed for euros. The network refused them, as it should.
The default is gone.

Then I measured the group size again instead of assuming it. An event for an
ordinary asset carries the asset's full name, so it is longer than one for XLM:

| Paying in | Settled | Failed |
| --- | --- | --- |
| XLM | 40 | 41 |
| Test euros | [31](https://stellar.expert/explorer/testnet/tx/d0556ce83c37b116365fa96e933356454da4a1ce0b51e378ffde22535c25f664) | [32](https://stellar.expert/explorer/testnet/tx/be07037ae71821058dd8171575cd4c4edc3239005b0b49a42a9b12e4f469ed70) |

The site would have offered to settle groups of up to 40 and failed. It now stops
at 30.

`npm run prove` runs in euros too, and checks that signing cost the four people
no network fee: their XLM balances don't change at all.
