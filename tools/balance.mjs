/**
 * Per-strategy win rate against the whole field.
 *
 * Share of *total* wins hides a strategy that wins every match it plays, so
 * this measures each strategy's own record: matches won / matches played.
 * Run with: node tools/balance.mjs [seeds]
 */
import { CFG, simulate, isOverextended, other, band } from "../src/engine.js";

export const FIELD = {
  /** Never pulls back. Lives in the `hold` band. */
  camp: () => true,
  /** Never leans out. */
  turtle: () => false,
  /** In and out fast — too fast: it never settles, so it is always scrambling. */
  jiggler: (g, now) => now % 560 < 280,
  /** A proper jiggle: a real beat in cover, then a short peek. */
  bait: (g, now) => now % 900 < 300,
  /** Commits and stays committed just short of over-extending. */
  swinger: (g, now) => now % 1800 < 1100,
  /** The old "disciplined" rhythm, kept so a regression shows up. */
  rhythm: (g, now) => now % 2600 < 1500,
  /** Random. The booth button-masher. */
  masher: (g, now, me, rand) => rand() > 0.5,
  /** Waits for the opponent to over-extend, then punishes. */
  patient: (g, now, me) => isOverextended(g, other(me), now),
  /** Copies whatever the opponent is doing. */
  mirror: (g, now, me) => g[other(me)].out,
  /** Reads the opponent's band and plays the band that beats it — without
   *  ever leaning back out before it has settled, which would hand the duel
   *  away whatever band it was aiming for. */
  reader: (g, now, me) => {
    const mine = g[me];
    const foe = g[other(me)];
    const settled = now - mine.hidSince >= CFG.settleMs;
    if (!foe.out) {
      // Free space: take it, but come off the angle before it turns.
      return mine.out ? now - mine.since < CFG.overextendMs * 0.8 : settled;
    }
    const want = { hold: "swing", swing: "jiggle", jiggle: "hold" }[band(g, other(me), now)];
    if (want === "jiggle") return mine.out ? false : settled;
    return mine.out || settled;
  },
};

export function table(seeds = 15, cfg = CFG) {
  const names = Object.keys(FIELD);
  const rec = Object.fromEntries(names.map((n) => [n, { w: 0, p: 0 }]));
  const head = {};
  for (const a of names) {
    for (const b of names) {
      if (a === b) continue;
      let aw = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        const g = simulate(FIELD[a], FIELD[b], { seed, cfg });
        rec[a].p++;
        rec[b].p++;
        if (g.winner === "p1") { rec[a].w++; aw++; }
        else if (g.winner === "p2") rec[b].w++;
      }
      head[`${a} vs ${b}`] = aw / seeds;
    }
  }
  const rates = Object.fromEntries(names.map((n) => [n, rec[n].w / rec[n].p]));
  return { rates, head };
}

if (process.argv[1] && import.meta.url.endsWith("balance.mjs")) {
  const seeds = Number(process.argv[2] || 15);
  const { rates, head } = table(seeds);
  const sorted = Object.entries(rates).sort((a, b) => b[1] - a[1]);
  console.log(`per-strategy win rate (${seeds} seeds per pairing)\n`);
  for (const [n, r] of sorted) console.log(`  ${n.padEnd(12)} ${(r * 100).toFixed(0).padStart(3)}%`);
  const spread = sorted[0][1] - sorted[sorted.length - 1][1];
  console.log(`\n  best ${(sorted[0][1] * 100).toFixed(0)}%  worst ${(sorted[sorted.length - 1][1] * 100).toFixed(0)}%  spread ${(spread * 100).toFixed(0)}pts`);
  const bad = Object.entries(head).filter(([, r]) => r === 1 || r === 0);
  if (bad.length) {
    console.log(`\n  hard counters (${bad.length}):`);
    for (const [k, r] of bad.slice(0, 14)) console.log(`    ${k.padEnd(28)} ${r === 1 ? "always wins" : "always loses"}`);
  }
}
