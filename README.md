# PEEK

A sixty-second duel over one angle. Two players, one keyboard, one meter between them.

Built for the **Cloud9 x JetBrains hackathon**, Event mini game category — a booth game, which
means a stranger has to understand it in about four seconds and a round has to be over before
they get bored.

**Play:** https://peek.boostx-api.workers.dev · **Controls:** Blue holds `A`, Orange holds `L`. `R` resets the score.

---

## The rules, in one paragraph

Hold your key to lean out of cover. While you are out and they are not, the meter runs toward
you. When you are both out, the duel resolves on *how long each of you has been exposed*:

```
JIGGLE  (out under 0.3s)  beats  SWING
SWING   (out 0.3s - 1.0s) beats  HOLD
HOLD    (out 1.0s - 2.6s) beats  JIGGLE
```

Two things sit outside that cycle and lose to all of it. Stay out past 2.6s and the angle goes
**stale** — it stops paying and you lose the next duel. Lean back out before you have been in
cover for half a second and you are **not set** — you lose until you are.

First to push the meter to 100, or whoever is ahead when the clock runs out.

## Why it is built this way

A booth game has about four seconds to teach itself. So the band you are in is the biggest thing
on the screen, and under it the game tells you what you currently beat and what currently beats
you. Nobody reads rules at a conference; they read `HOLD / beats JIGGLE / loses to SWING` while
their thumb is on the key, and the triangle arrives on its own.

## Balance was measured, not felt

The rules live in [`src/engine.js`](src/engine.js) — no DOM, no clock of its own, every decision
taking `now` as an argument. That exists so the whole game can be played by a bot at a fake clock,
which is the only honest way to answer "is one strategy just better?"

`tools/balance.mjs` plays ten strategies against each other and reports each one's own win rate.
`tools/sweep.mjs` searches the rule constants for a field where nobody runs away with it.

Three versions of these rules felt fine to play and were broken:

| Version | What the simulation found |
|---|---|
| "Whoever leaned out longer wins, unless they over-extended" | Reads like a triangle, is a ladder. Sitting just inside the punish window was strictly best: **93%** |
| The three-band cycle, with no penalty for spam | A pure rock-paper-scissors makes randomness unexploitable. A coin-flip bot beat every deliberate strategy: **75%** |
| Bands plus the scramble penalty, no stale band | A camper simply sat in `hold` and beat every rhythm that has to re-enter through `jiggle`: **94%** |

Where it stands now, 25 seeds per pairing, measured by `npm run balance`:

```
reader   83%   <- reads the opponent's band and plays the counter
bait     72%
rhythm   67%
swinger  56%
camp     44%
mirror   39%
jiggler  33%
masher   22%   <- random
turtle   11%
patient   0%
```

Reading the opponent is the best strategy, no fixed pattern passes 72%, and camping, mashing and
turtling are all losing play. `reader` is held to a looser bar than the rest on purpose: it
inspects the opponent's band every 16ms, which nobody at a booth can do, and the field it plays
contains four deliberately poor strategies for it to farm.

My own first test was wrong in the same way the rules were. It measured each strategy's share of
*total* wins, which hides a strategy that wins every match it plays — it is now per-strategy win
rate, which is what [`test/engine.test.mjs`](test/engine.test.mjs) asserts on.

## Built for a table with a queue at it

Judging includes a Senior Events Manager, so the booth details are not an afterthought:

- **Static page.** The rules run in the browser, so after the first load there is no server to
  lose on conference wifi.
- **One keyboard, two players.** Nothing to pair, install or sign into.
- **Sixty seconds a round**, so the queue moves.
- **A streak board**, not a high-score table. What a queue wants to beat is the pair currently
  holding the table, and a streak says that in one number. Three initials, kept in
  `localStorage`, so a cabinet survives a refresh between shifts.
- **Attract loop.** A machine nobody has touched for 45 seconds returns to the title card and
  clears the score, so the next pair does not inherit the last pair's game.
- **Focus guard.** A stray click at a booth steals focus and leaves a key stuck down, which is
  worse than a dropped round. Losing focus pulls both players back into cover.
- `R` resets the score without a reload.

## Running it

```bash
npm install
npm test          # 13 tests: the triangle, the two overrides, the economy, the field
npm run balance   # the table above
npm run sweep     # search the constants
npm run dev       # play it
```

`npm run build` copies `src/engine.js` to `web/`, which is the whole build step. The page is
static and the rules run in the player's browser, so a booth with bad conference wifi still has a
working game after the first load.

## Layout

```
src/engine.js          the rules. No DOM, no clock, no randomness.
web/index.html         the game. Owns the keyboard and the clock, owns no rules.
test/engine.test.mjs   13 tests, most of them about balance
tools/balance.mjs      per-strategy win rate across a field of ten
tools/sweep.mjs        constant search, scored on how flat the field comes out
```

## License

MIT — see [LICENSE](LICENSE).
