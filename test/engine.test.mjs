import { test } from "node:test";
import assert from "node:assert/strict";
import { CFG, createGame, setOut, step, band, scrambling, isOverextended } from "../src/engine.js";
import { table } from "../tools/balance.mjs";

/**
 * These are balance tests, not coverage. A booth game that one obvious
 * strategy always wins is a boring game, and nobody finds that out by playing
 * it twice at their own desk — the first two versions of these rules each had
 * a strategy winning 88% or more of its matches, and both felt fine to play.
 */

const advance = (g, from, to, stepMs = 16) => {
  for (let t = from; t < to; t += stepMs) step(g, t, stepMs);
  return g;
};

/** A game with the opening cooldown already spent, so duels resolve past 1700ms. */
const armed = () => {
  const g = createGame(0);
  g.lastTrade = 0;
  return g;
};

const firstTrade = (g) => g.events.find((e) => e.type === "trade");

// --------------------------------------------------------------- the bands
test("exposure age sorts a player into one of four bands", () => {
  const g = createGame(0);
  setOut(g, "p1", true, 0);
  assert.equal(band(g, "p1", 10), "jiggle");
  assert.equal(band(g, "p1", CFG.jiggleMs + 10), "swing");
  assert.equal(band(g, "p1", CFG.holdMs + 10), "hold");
  assert.equal(band(g, "p1", CFG.overextendMs + 10), "stale");
});

// ------------------------------------------------------------- the triangle
test("a swing catches a settled hold, and that counts as a punish", () => {
  const g = armed();
  setOut(g, "p1", true, 0); // by 1700ms this is a hold
  setOut(g, "p2", true, 1300); // ...and this is still a swing
  advance(g, 1300, 1900);

  assert.equal(g.trades.p2, 1, "the swing should take it");
  assert.equal(firstTrade(g).punish, true);
  assert.equal(g.p1.out, false, "the loser is forced back into cover");
});

test("a jiggle catches a swing", () => {
  const g = armed();
  setOut(g, "p2", true, 1200); // swing by the time the cooldown lifts
  setOut(g, "p1", true, 1500); // jiggle
  advance(g, 1500, 1900);

  assert.equal(g.trades.p1, 1, "the jiggle should take it");
  assert.equal(firstTrade(g).punish, false, "a jiggle beating a swing is not a punish");
});

test("a hold beats a jiggle, so never committing cedes the space", () => {
  const g = armed();
  setOut(g, "p1", true, 0); // hold
  setOut(g, "p2", true, 1600); // jiggle
  advance(g, 1600, 1900);

  assert.equal(g.trades.p1, 1, "the hold should take it");
});

test("the same band is a stand-off, not a millisecond race", () => {
  const g = armed();
  setOut(g, "p1", true, 0);
  setOut(g, "p2", true, 100); // 100ms apart, so both are holds at any resolution
  advance(g, 100, 2500);

  assert.equal(g.trades.p1 + g.trades.p2, 0, "neither should win outright");
});

// --------------------------------------------------------- the two overrides
test("an over-extended angle loses to anything, whatever band would say", () => {
  const g = armed();
  setOut(g, "p1", true, 0); // stale past overextendMs
  setOut(g, "p2", true, CFG.overextendMs + 50); // jiggle, which a hold would beat
  assert.ok(isOverextended(g, "p1", CFG.overextendMs + 50));

  advance(g, CFG.overextendMs + 50, CFG.overextendMs + 400);
  assert.equal(g.trades.p2, 1, "the stale angle should lose");
  assert.equal(firstTrade(g).punish, true);
});

test("leaning back out too soon loses the duel the band would have won", () => {
  const g = armed();
  setOut(g, "p1", true, 1300); // swing, properly set
  setOut(g, "p2", true, 0);
  setOut(g, "p2", false, 1500); // ...in cover for only 100ms
  setOut(g, "p2", true, 1600); // ...and straight back out: scrambling

  assert.equal(band(g, "p2", 1716), "jiggle", "band alone would hand this to p2");
  assert.equal(scrambling(g, "p2", 1716), true);
  advance(g, 1600, 1900);
  assert.equal(g.trades.p1, 1, "the settled player should take it anyway");
});

test("the scramble penalty wears off once a player is set again", () => {
  const g = createGame(0);
  setOut(g, "p1", true, 0);
  setOut(g, "p1", false, 100);
  setOut(g, "p1", true, 200); // only 100ms of cover
  assert.equal(scrambling(g, "p1", 300), true);
  assert.equal(scrambling(g, "p1", 200 + CFG.settleMs + 1), false);
});

// ------------------------------------------------------------- the economy
test("map control pays, a jiggle barely does, and a stale angle costs", () => {
  const g = createGame(0);
  setOut(g, "p1", true, 0); // p2 stays in cover the whole time

  advance(g, 0, CFG.jiggleMs);
  const afterJiggle = g.control;
  assert.ok(afterJiggle < 2, `a jiggle should pay almost nothing, got ${afterJiggle.toFixed(2)}`);

  advance(g, CFG.jiggleMs, CFG.overextendMs);
  const held = g.control;
  assert.ok(held > afterJiggle + 8, "holding uncontested space has to be worth taking");
  assert.ok(held < CFG.winAt, "...but not enough to win the round on its own");

  advance(g, CFG.overextendMs, CFG.overextendMs + 2000);
  assert.ok(g.control < held, "standing in the open past the mark should start costing");
});

test("a stalemate drifts to the last winner rather than stalling", () => {
  const g = createGame(0);
  g.lastWinner = "p2";
  advance(g, 0, 3000); // nobody leans out at all
  assert.ok(g.control < -5, `expected drift to orange, got ${g.control}`);
});

test("the round ends on the clock if nobody is pushed off the meter", () => {
  const g = createGame(0);
  g.lastWinner = "p1";
  advance(g, 0, CFG.roundMs + 64, 64);
  assert.equal(g.running, false);
  assert.ok(["p1", "p2", null].includes(g.winner));
});

// --------------------------------------------------------------- the field
test("no fixed pattern runs away with the field", () => {
  const { rates } = table(25);
  const sorted = Object.entries(rates).sort((a, b) => b[1] - a[1]);

  // `reader` is held to a looser bar on purpose: it inspects the opponent's
  // band every 16ms, which no human at a booth can do, and the field it plays
  // contains four deliberately poor strategies for it to farm. The number that
  // matters for balance is the best *memorisable* pattern.
  for (const [name, r] of sorted) {
    const cap = name === "reader" ? 0.85 : 0.75;
    assert.ok(r <= cap, `${name} wins ${(r * 100).toFixed(0)}% of its matches — dominant`);
  }
  assert.ok(
    sorted[0][1] >= 0.6,
    `the best strategy only manages ${(sorted[0][1] * 100).toFixed(0)}% — nothing is working`,
  );
  // Reading the opponent has to beat every fixed rhythm, or the game rewards
  // memorising a pattern instead of watching the other player.
  const bestPattern = Math.max(...sorted.filter(([n]) => n !== "reader").map(([, r]) => r));
  assert.ok(
    rates.reader > bestPattern,
    `a fixed pattern (${(bestPattern * 100).toFixed(0)}%) matches reading (${(rates.reader * 100).toFixed(0)}%)`,
  );
});

test("spam and camping are not winning strategies", () => {
  const { rates } = table(25);
  for (const lazy of ["camp", "turtle", "masher", "jiggler"]) {
    assert.ok(
      rates[lazy] < rates.reader,
      `${lazy} (${(rates[lazy] * 100).toFixed(0)}%) matches or beats reading ` +
        `(${(rates.reader * 100).toFixed(0)}%)`,
    );
  }
  assert.ok(rates.turtle < 0.25, "never leaning out has to lose");
});
