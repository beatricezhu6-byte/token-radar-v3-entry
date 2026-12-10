# Token Radar v3

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/beatricezhu6-byte/token-radar-v3-entry/rank.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/beatricezhu6-byte/token-radar-v3-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token-launch radar for [make.fun](https://make.fun/bounty/token-radar-01).
It takes the sealed snapshot of the protocol universe and ranks every
protocol that records no token by an implied launch value, gives each row a
farm plan, and ships a static dashboard to browse the whole board.

## Running it

```sh
node main.ts --input <snapshot.json|directory> --output <dir>
```

By default it reads `/input/snapshot.json` and writes `/output`
(`MAKEFUN_OUTPUT_DIR` stands in for `/output` outside the grader). The run
writes `board.json`, `data.js`, the static `dashboard/`, `screenshots/` and
`dossier.json`, and it runs the gate itself: the board must cover the whole
watchlist, rank 1..n, and carry farm steps of 3–12 steps of 20–600
characters each. Two runs produce byte-identical outputs — check by running
twice into two directories and diffing them; they must match byte for byte.

Node 22, standard library only; the dossier builder in `vendor/` is the
kit's own, vendored byte-for-byte.

## How a row is valued

```
implied value = TVL × comps multiple × growth × tenure
```

- **Comps multiple.** The median market-cap-to-TVL ratio of the
  token-bearing protocols in the same category — the market's own pricing of
  that kind of business. A category with few priced peers of its own does
  not jump to a different number: its median is **shrunk toward its
  family's median**, the category's own peers carrying weight in proportion
  to how many there are, so the estimate moves smoothly as a category gains
  peers. A single outlying peer is pulled back toward the family first.
  Clamped to 0.02–2.00.
- **Growth.** The protocol's 7-day TVL change, clamped to −50%…+100% and
  weighted at 0.4 — a fast-growing protocol is worth more than one the same
  size that is shrinking.
- **Tenure.** How long the protocol has run with no token recorded, from its
  first tracked day: 0.75× at age zero, rising to 1.20× at three years.
- **The board.** All 40 watchlist protocols, plus every other pre-token
  protocol below the $50M floor the snapshot can rank — the early rows this
  radar exists to find, with no cut at an arbitrary count. Protocols whose
  token already trades are kept apart, in the comps table.

## What v3 changes from v1/v2

- **Shrinkage instead of a hard tier switch.** v1 used a category median
  when it had ≥3 priced peers and fell back to the global median otherwise;
  v2 added a family-group fallback tier. v3 blends instead: the category's
  own median is winsorised to within 4× of its family's median and mixed
  with the family prior at a fixed weight of 3, so a thin category never
  jumps when one peer arrives or leaves. One-peer categories with an extreme
  median — Risk Curators at 2.97×, Chain at 3.03× — no longer set the price
  alone.
- **The complete board.** v1/v2 ranked the watchlist plus the 160
  highest-TVL pre-token protocols below the floor. v3 ranks all 186 of them:
  226 rows, no arbitrary cut.
- **A rationale per row.** Each detail view now says why the row ranks where
  it does, in one sentence built from the row's own figures.

Implied value is this entry's own claim, never make.fun's, and never a
prediction that a token will be issued, or when.
