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
