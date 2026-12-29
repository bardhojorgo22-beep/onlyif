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
| After | [40](https://stellar.expert/explorer/testnet/tx/ac578c58ae469c3b38f40528b95daab77aff2e19b6185f3f78eb1ccf1d30d1e3) (41 failed), fee 0.052 XLM (corrected: 0.057 was the maximum) |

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

## 28 Dec, evening: two problems found in review

**The first group could lock others out.** `settle` took the first group that
fitted, so someone could settle with three people while a fourth was still
reading the plan, and the three paid more. A plan now has `settle_from`, and the
contract refuses before it (error 113). Simulation catches that before anything
is sent, so `npm run prove` also sends it anyway to put the refusal
[on the ledger](https://stellar.expert/explorer/testnet/tx/4f7b4d3dd55f018e4d242986f25dc4f19d162981dd4df53bdcc2db70b4486adc).
In the browser, two people were ready at €45 each. A third joined during the wait
and all three paid €30.

**The noticeboard could be filled with junk.** It has 100 places and takes any
text. The organiser can now `remove` entries, and the site counts only entries
that are genuine pledges for this plan, put there by the person who signed them.

Testing that on testnet (`npm run board`) showed a third problem that I hadn't
expected. With 20 accounts posting at once, most calls passed simulation and then
[failed on the ledger](https://stellar.expert/explorer/testnet/tx/dbee874e20be5f80f0867433591a6664c63c472d0f1358dd933c83485cb2c7f8)
with `resource_limit_exceeded`: each new name makes the board a little longer than
the space the next call had reserved. Neighbours who all open the link at the same
time would have hit it. Trying again wasn't enough, because about one call got
through per ledger. `post` now reserves room for about 40 more names.

```
$ npm run board
board: 1 real pledge (Ana), 99 junk, 1 turned away because it was full
cleared in one transaction: https://stellar.expert/explorer/testnet/tx/3d416f6425794990c6f612e8c45200781f31e0599df1ef4686c3b5d9866c7139
board: 1 real pledge, 0 junk
all checks passed
```

The group limit is the same on the new contract: 31 settled, 32 failed.

## 28 Dec, night: signing with a wallet

A pledge is an authorization entry, and Freighter can sign those on their own. So
the wallet only approves; this browser's test account sends everything and pays.
Freighter's source (5.55) shows that it accepts the address-bound form that the
SDK now makes, checks the network and the account, and signs the SHA-256 of it.

I have no real wallet on this machine, so `test/wallet.test.js` uses a stand-in
that follows those rules. In a browser with the same stand-in, a pledge was
refused, then approved, replaced, and settled on testnet. The real extension
still has to be tried.

`@stellar/freighter-api` pins a `semver` with a known problem
(GHSA-rfgr-cjwv-66j6), so `package.json` overrides it with the fixed 7.8.6.

## 28 Dec, night: other browsers, and a read through the contract

The guided demo, cheating attempts included, ran on the live site in Chromium,
Firefox and WebKit (Safari's engine), from 320 to 1440 pixels wide, with no page
errors. That is automated testing on a computer, not a real phone.

I also read the contract as an attacker would. One question was worth a test: can
somebody list the contract itself as a fake participant, to make a group look
larger? They can't, even if money was sent to it by mistake.

## 28 Dec, night: a strict review

I had the project reviewed by separate AI agents that hadn't seen how it was
built: one as a strict judge, one as an attacker, one as a first-time visitor.
The judge found real mistakes, and all of these are fixed:

- **A network hiccup could mark a neighbour as broke.** A failed balance check
  counted as zero, and that answer was kept until you reloaded the page.
- **"Nobody was charged" could be wrong.** If the connection dropped after sending,
  the page called it a refusal. Now it keeps asking until the transaction has gone
  through or is too old to, and says so when it can't tell.
- **A 31st pledge blocked a plan**, although 30 of them could have settled.
- **A failed withdrawal said nothing**, so you could think you were out.
- The README gave the largest group's *maximum* fee as its fee. It paid 0.033 XLM.

New tests cover the first three. `npm run browser` clicks through the site in three
browsers, and GitHub now rebuilds the contracts and compares them byte for byte with
the ones in the repo:

```
$ npm run browser
ok   chromium: guided demo and three cheats, 320 px wide (56 s)
ok   chromium: guided demo and three cheats, 1440 px wide (62 s)
ok   chromium: two people share a plan (65 s)
ok   firefox: two people share a plan (62 s)
ok   firefox: guided demo and three cheats, 1440 px wide (64 s)
ok   firefox: guided demo and three cheats, 320 px wide (65 s)
ok   webkit: two people share a plan (49 s)
ok   webkit: guided demo and three cheats, 320 px wide (54 s)
ok   webkit: guided demo and three cheats, 1440 px wide (58 s)
all checks passed
```

## 28 Dec, night: an attacker's review

A second AI agent tried to break the contract and the site. It found no way to
charge anyone beyond a pledge they had signed. The website had real problems, all
fixed there, so the contract didn't change:

- **An old, higher pledge could still be used.** The organiser can take a pledge
  off the board, but that doesn't cancel the signature. The site then let you sign
  a lower one without cancelling the first. In the reviewer's test a €200 pledge was
  removed, its owner signed for €50, and the saved copy was used to
  [charge €150](https://stellar.expert/explorer/testnet/tx/3426d35c3d1d733d938049ec48e78c9e81460643827d76ca3855675963c73ebc).
  Now the browser remembers that you signed, warns you, and cancels the old pledge
  before you sign again. With a wallet it always cancels first.
- **One pledge that can't work blocked everyone.** For example a cap of zero, or an
  account that gave up its key. Impossible terms are now ignored, and if settling is
  refused, the site looks for one person to leave out.
- **The receipt could be fooled** by settling through another contract. It now adds
  up the euros that really moved.
- **You couldn't see who gets the money.** The plan page now shows the account.
- "1,200" was read as €1.20, and a name could contain characters that reverse text.

`npm run browser` now replays the first attack and checks that error 110 stops it:

```
$ npm run browser -- chromium
ok   chromium: two people share a plan (52 s)
ok   chromium: a removed pledge can't be used after signing again (52 s)
ok   chromium: guided demo and three cheats, 320 px wide (57 s)
ok   chromium: guided demo and three cheats, 1440 px wide (61 s)
all checks passed
```

## 28 Dec, night: a first-time visitor's review

A third AI agent used the site as a hackathon judge, a building manager and a
designer would, on phone and computer sizes. The idea came across within seconds,
but these got in the way, and are fixed:

- **On a phone, the first button seemed dead for 12 to 15 seconds.** Its progress text
  was just below the screen. Now the button itself says what's happening.
- **Losing the connection while paying was a dead end.** The payment went through but
  the result never appeared. Replayed at phone size, with the network cut 2 seconds
  after pressing and back 5 seconds later: the page now finds the result by itself.
- **Raw error messages** like "Failed to fetch" are now plain sentences, with a way to
  try again.
- The building covered the field you were typing in, neighbours swapped flats after
  paying, and a half-copied link quietly opened the demo.
- The building now reacts when you cheat: the shutters fall and nobody is charged.

Replayed in a browser:

```
cut link: This link looks incomplete
0 -> The cost has to be at least €1.
focused field on top: cap
offline before: Can’t reach Stellar’s test network. Check your connection and try again.
cut while settling: recovered by itself
```

One run of `npm run prove` then failed on "sent anyway, it fails on the ledger". My
log had cut off the reason. The next full run passed, and so did 12 repeats of that
step, so I don't know the cause. While looking, I found that the site treated the
answers "try again later" and "already have it" from Stellar's servers as refusals.
Both are handled now, with a test.

## 28 Dec, late: a second strict review

A new AI judge, who hadn't seen the first review, went through the improved version.
The worst finding was a mistake in one of today's fixes:

- **A slow network could drop an innocent person and charge the others more.** The
  search for "one person to leave out" also started when the network was only slow or
  busy. Now it starts only when the contract itself refuses. And it no longer settles
  with a smaller group by itself: it says who is out, shows the new shares, and nobody
  is charged until someone presses again.
- **Replacing a pledge could offer a fresh form halfway through**, and **you couldn't
  name anyone who joined after you had started typing**. Both are replayed in
  `npm run browser` now.
- The "Ben spends his money" trick could have called a slow network a failed
  transaction. It now needs a real failure on the ledger.
- Deadlines follow the ledger's clock instead of the phone's.

New: a plan that doesn't fit says what would make it work, such as "One more person,
for €30 or more". A test checks the answers against 500+ random groups: a cent less,
or one person fewer, never works. And the demo shows exactly what Ana signed.

The browser test also timed out on the desktop size, twice. It turned out to be a real
bug: buttons moved up 2 pixels under the mouse. With the mouse on a button's bottom
edge, the button moved away, fell back, and shook without end. Buttons don't move any
more.

## 28 Dec, late: a shorter first wait

The demo makes its test accounts and opens a plan on testnet, which takes about 15
seconds. That now starts when the page opens, while people are still reading. If it
fails, the button starts over. One run each, at phone size, from pressing the button to
"Five have signed":

| | Wait |
| --- | --- |
| Before, pressing after 8 seconds of reading | 13.1 s |
| After, pressing after 8 seconds | 8.5 s |
| After, pressing after 15 seconds | 1.9 s |
| After, pressing at once | 16.7 s |
| After, offline during the early setup, then back | 20.3 s |

## 28 Dec, night: a second attack on the website

Another AI reviewer attacked the changed website, working in its own copy. It found no
way to charge anyone more than they signed for. It did find these, now fixed:

- **A condition could vanish.** If Ben ticked "only if Ana is in" and Ana was replacing
  her pledge at that moment, her box went away and came back without its tick. Ben then
  signed without his condition. A condition someone chose now stays until they remove it.
- **The last press could charge more than the page showed.** Cleo had spent her money,
  the page still said €30 each, and Ben and Ana paid €45. That was within what they
  signed, but nobody had seen it. Now nobody is charged until someone presses again.
- **A replacement that failed halfway still said "You're in".**
- **Switching accounts while a wallet was asking** put the pledge under the wrong account.
- **A wallet user couldn't withdraw from a new browser**, because the browser's own
  account, which pays the fee, was still empty.
- One request that never got an answer stopped the page from updating. Requests now give
  up after 15 seconds.
- With a device clock two minutes slow, nothing could be sent. Transactions now use the
  ledger's clock.
- One passing refusal could put the wrong person out. Accounts whose owner gave up their
  key are now found before anyone settles.
- A group of more than 30 where everyone is named by someone was called too large, even
  if a smaller group would have worked.

I replayed the first five and the slow clock in a browser, with a pretend wallet for the
two about wallets. `npm run browser` has a fifth check now, for the shares and the clock.

## 28 Dec, late night: the README on clean machines

A GitHub workflow (`readme.yml`) now does what the README says inside plain `node:22` and
`rust` containers, straight from a public clone. The first run, on Node 20, showed that
the README was wrong: Stellar's SDK needs Node 22.12 or newer. Fixed. The same workflow
runs gitleaks over every commit on every branch: no leaks found.

"Start a plan" has three examples to start from: a building repair, a pitch booking and
a group order.

## 29 Dec, just after midnight: a fact check and a visitor

One AI reviewer checked every claim in the README against the code, the transactions and
the sources. No number or link was wrong, but about ten sentences claimed a little too
much, so they're more careful now. Another tried the live site like a judge with five
minutes. Fixed: a long word in a plan's name stretched the page, and a plan that ran out
of time could still say that everyone's conditions hold. The wallet once called Freighter
is now called Varial, so the site says that.

## 29 Dec, 01:55: settled in Circle's testnet EURC

Joani asked Circle's faucet for test EURC at about 23:49 on 28 Dec. The 20 EURC had arrived
by 01:54. Then `npm run eurc` ran against the same contract, with no changes:

```
settled in EURC: https://stellar.expert/explorer/testnet/tx/683271e766fb5afdfc2f0297d3f64e7ace144dd6ae5c899246655c4a6ab1f3ab
  Ana   -4 EURC
  Ben   -4 EURC
  Cleo  -4 EURC
  Payee 12 EURC
```

Horizon shows the limits going in (6, 5 and 4), 12 going to the payee, and 2 and 1 going
back, all in one transaction. The three people and the payee are test accounts the script
made. The website still uses test euros only.
