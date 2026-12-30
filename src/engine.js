/**
 * PEEK — the rules, with no DOM and no clock of its own.
 *
 * Everything that decides who wins lives here, takes `now` as an argument and
 * returns events. That makes the whole game testable at a fake clock, which is
 * the only way to be honest about balance: "it felt fine when I played it" is
 * not evidence that a strategy cannot be degenerate.
 */

export const CFG = {
  roundMs: 60_000,
  // The three bands of exposure. They are not a ladder — see `beats`.
  jiggleMs: 300, // under this you are still jiggling: unaimed, hard to punish
  holdMs: 1000, // past this you are settled on the angle: readable
  overextendMs: 2600, // past this the angle stops paying and starts costing
  settleMs: 520, // you must have been in cover this long for a peek to count
  tradeCooldown: 1700, // a beat after a trade before the next can resolve
  controlPerWin: 14, // meter swing for winning a trade
  punishBonus: 9, // ...plus this when a swing caught a settled hold
  bleedPerSec: 3.4, // drift to the last winner while both hide
  pokePerSec: 11, // what a second of uncontested map control is worth
  overextendPokeMul: -0.6, // ...which inverts once you are over-extended
  winAt: 100, // meter runs -100 (orange) .. +100 (blue)
};

/**
 * What beats what.
 *
 * `swing` (committed, already aimed) beats `hold` (settled and readable):
 * peeker's advantage. `jiggle` (in and out, never committed) beats `swing`:
 * the swing arrives at an angle nobody is standing on and gets caught
 * repositioning. `hold` beats `jiggle`: a player who never commits cedes the
 * space, so the holder simply takes it.
 *
 * This cycle is the whole game. An earlier version resolved duels by "whoever
 * leaned out longer wins, unless they over-extended", which reads like a
 * triangle and is actually a ladder: sitting just inside the punish window is
 * then strictly best, and the simulation duly found it — one strategy won 93%
 * of its matches.
 */
export const BEATS = { swing: "hold", jiggle: "swing", hold: "jiggle" };

export const other = (who) => (who === "p1" ? "p2" : "p1");

export function createGame(startedAt = 0, cfg = CFG) {
  return {
    cfg,
    running: true,
    startedAt,
    endsAt: startedAt + cfg.roundMs,
    control: 0,
    lastWinner: null,
    lastTrade: -Infinity,
    // Both start the round already set, not scrambling out of cover.
    p1: { out: false, since: startedAt, hidSince: startedAt - cfg.settleMs },
    p2: { out: false, since: startedAt, hidSince: startedAt - cfg.settleMs },
    trades: { p1: 0, p2: 0 },
    events: [],
  };
}

/**
 * Lean out, or pull back. A no-op if already in that state.
 *
 * Leaning out again before you have actually been in cover leaves you
 * scrambling, and a scrambling player loses any duel to a settled one. Without
 * this, mashing the button is the best strategy there is: random exposure is
 * unexploitable in a pure rock-paper-scissors, and the simulation showed
 * exactly that — a coin-flip bot beat every deliberate strategy in the field.
 */
export function setOut(g, who, out, now) {
  if (!g.running) return g;
  const p = g[who];
  if (p.out === out) return g;
  if (!out) p.hidSince = now; // the cover clock starts when you pull back
  p.out = out;
  p.since = now;
  return g;
}

/** True once a player has been exposed long enough for the angle to cost them. */
export function isOverextended(g, who, now) {
  return g[who].out && now - g[who].since > g.cfg.overextendMs;
}

/**
 * Which exposure band a player is in right now.
 *
 * `stale` is not part of the cycle: it is the punishment for staying on the
 * angle past the over-extend mark, and it loses to all three. Without it a
 * camper simply sits in `hold` forever and beats every rhythm that has to
 * re-enter through `jiggle`, which is what the simulation found.
 */
export function band(g, who, now) {
  const age = now - g[who].since;
  if (age >= g.cfg.overextendMs) return "stale";
  if (age < g.cfg.jiggleMs) return "jiggle";
  if (age < g.cfg.holdMs) return "swing";
  return "hold";
}

/**
 * True while a player is still recovering from leaning back out too soon.
 *
 * You must spend `settleMs` in cover for a peek to count. Re-expose sooner and
 * you lose duels regardless of band until you have been out that long — which
 * is what stops button-mashing being the best strategy in the game.
 */
export function scrambling(g, who, now) {
  const p = g[who];
  if (!p.out) return false;
  if (p.since - p.hidSince >= g.cfg.settleMs) return false;
  return now - p.since < g.cfg.settleMs;
}

/**
 * Advance the simulation to `now`. `dtMs` is the elapsed wall time being
 * accounted for, so the caller controls the step and tests can use big ones.
 */
export function step(g, now, dtMs) {
  if (!g.running) return g;
  const { cfg } = g;
  const dt = dtMs / 1000;
  const { p1, p2 } = g;

  if (p1.out && p2.out) {
    if (now - g.lastTrade > cfg.tradeCooldown) {
      const b1 = band(g, "p1", now);
      const b2 = band(g, "p2", now);
      const s1 = scrambling(g, "p1", now);
      const s2 = scrambling(g, "p2", now);
      const stale = (b1 === "stale") !== (b2 === "stale");
      // Order matters: an over-extended angle loses to anything, then a player
      // who never got set loses, and only then does the band cycle decide.
      let winner = null;
      let punish = false;
      if (stale) {
        winner = b1 === "stale" ? "p2" : "p1";
        punish = true;
      } else if (s1 !== s2) {
        winner = s1 ? "p2" : "p1";
      } else if (b1 !== b2 && b1 !== "stale") {
        winner = BEATS[b1] === b2 ? "p1" : "p2";
        const wb = winner === "p1" ? b1 : b2;
        const lb = winner === "p1" ? b2 : b1;
        punish = wb === "swing" && lb === "hold";
      }
      if (winner) {
        resolveTrade(g, winner, now, punish);
      }
    }
  } else if (p1.out !== p2.out) {
    const who = p1.out ? "p1" : "p2";
    g.control += (who === "p1" ? 1 : -1) * pokeRate(g, who, now) * dt;
  } else if (g.lastWinner) {
    // Both hiding: the round does not stall, it drifts to whoever last won.
    g.control += (g.lastWinner === "p1" ? 1 : -1) * cfg.bleedPerSec * dt;
  }

  g.control = Math.max(-cfg.winAt, Math.min(cfg.winAt, g.control));

  if (Math.abs(g.control) >= cfg.winAt) finish(g, g.control > 0 ? "p1" : "p2", "control", now);
  else if (now >= g.endsAt) finish(g, g.control === 0 ? null : g.control > 0 ? "p1" : "p2", "time", now);

  return g;
}

/**
 * What one second of uncontested map control is worth right now.
 *
 * A jiggle barely pays — you are not holding anything. A committed swing or a
 * settled hold pays in full, which is the reward for being the one standing in
 * a band that something else beats. Past the over-extend mark the angle turns
 * on you, so camping is not free income.
 */
export function pokeRate(g, who, now) {
  const { cfg } = g;
  const age = now - g[who].since;
  if (age < cfg.jiggleMs) return cfg.pokePerSec * 0.5 * (age / cfg.jiggleMs);
  if (age < cfg.overextendMs) return cfg.pokePerSec;
  return cfg.pokePerSec * cfg.overextendPokeMul;
}

function resolveTrade(g, winner, now, punish) {
  g.lastTrade = now;
  g.lastWinner = winner;
  g.trades[winner]++;
  const swing = g.cfg.controlPerWin + (punish ? g.cfg.punishBonus : 0);
  g.control += (winner === "p1" ? 1 : -1) * swing;
  // The loser is forced back into cover: you cannot sit inside a lost duel.
  const loser = other(winner);
  g[loser].out = false;
  g[loser].since = now;
  g[loser].hidSince = now;
  g.events.push({ type: "trade", winner, punish, at: now });
}

function finish(g, winner, how, now) {
  g.running = false;
  g.winner = winner;
  g.events.push({ type: "end", winner, how, at: now });
}

/** Run a whole match from a pair of strategies. Used by the balance tests. */
export function simulate(stratP1, stratP2, { stepMs = 16, seed = 0, cfg = CFG } = {}) {
  const g = createGame(0, cfg);
  let now = 0;
  let rng = seed || 1;
  const rand = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  while (g.running && now < cfg.roundMs + stepMs) {
    setOut(g, "p1", !!stratP1(g, now, "p1", rand), now);
    setOut(g, "p2", !!stratP2(g, now, "p2", rand), now);
    step(g, now, stepMs);
    now += stepMs;
  }
  return g;
}
