/**
 * Search the rule constants for a field where no strategy runs away with it.
 *
 * Balance is not something you feel at your own desk after two games. This
 * grades a candidate on the spread between the best and worst strategy in the
 * field, plus a penalty when a degenerate strategy (camp, turtle) is near the
 * top — a flat field of bad strategies is not a balanced game.
 */
import { CFG } from "../src/engine.js";
import { table } from "./balance.mjs";

const GRID = {
  jiggleMs: [300, 350, 420],
  holdMs: [800, 1000, 1200],
  settleMs: [350, 420, 520],
  tradeCooldown: [900, 1300, 1700],
  overextendMs: [2200, 2600],
  pokePerSec: [7, 9, 11],
};

function score(rates) {
  const vals = Object.values(rates);
  const best = Math.max(...vals);
  // Degenerate play must sit at the bottom; deliberate play must sit at the top.
  const degenerate = Math.max(rates.camp, rates.turtle, rates.masher, rates.jiggler);
  const skilled = Math.min(rates.reader, rates.bait);
  return (
    Math.max(0, best - 0.68) * 4 + // nobody runs away with it
    Math.max(0, degenerate - 0.45) * 3 + // spam and camping stay poor
    Math.max(0, 0.5 - skilled) * 3 + // reading still has to pay
    (best - Math.min(...vals)) * 0.5
  );
}

const keys = Object.keys(GRID);
const results = [];
const combos = keys.reduce((n, k) => n * GRID[k].length, 1);
process.stderr.write(`sweeping ${combos} combinations\n`);

function* each(i = 0, acc = {}) {
  if (i === keys.length) { yield { ...acc }; return; }
  for (const v of GRID[keys[i]]) yield* each(i + 1, { ...acc, [keys[i]]: v });
}

for (const over of each()) {
  if (over.holdMs <= over.jiggleMs + 300) continue;
  if (over.tradeCooldown <= over.holdMs) continue; // hold must be reachable between duels
  const cfg = { ...CFG, ...over };
  const { rates } = table(7, cfg);
  results.push({ over, rates, s: score(rates) });
}

results.sort((a, b) => a.s - b.s);
for (const r of results.slice(0, 5)) {
  const line = Object.entries(r.rates).sort((a, b) => b[1] - a[1])
    .map(([n, v]) => `${n} ${(v * 100).toFixed(0)}%`).join("  ");
  console.log(`score ${r.s.toFixed(3)}  ${JSON.stringify(r.over)}\n   ${line}\n`);
}
