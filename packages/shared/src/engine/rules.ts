import type { MatchConfig, PlayerId } from '../types.js';

/** Max points available per track (1 for artist, 1 for title). */
export const MAX_POINTS_PER_ROUND = 2;

export const DEFAULT_TARGET_POINTS = 10;

export function configForMode(
  mode: MatchConfig['mode'],
  targetPoints = DEFAULT_TARGET_POINTS,
  tolerance: NonNullable<MatchConfig['tolerance']> = 'lenient',
  quiz?: MatchConfig['quiz'],
): MatchConfig {
  const c: MatchConfig = { mode, targetPoints, setsToWin: mode === 'volley' ? 3 : 1, tolerance };
  if (quiz && quiz !== 'music') c.quiz = quiz;
  return c;
}

/**
 * Set-winner rule (evaluated only after a round is fully completed):
 * A player wins the set when they have at least `target` points AND strictly lead everyone else.
 * If the top players are tied at/above the target, play continues until one leads after a completed round.
 */
export function checkSetWinner(points: Record<PlayerId, number>, target: number): PlayerId | null {
  const entries = Object.entries(points);
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const [leader, second] = sorted;
  if (!leader) return null;
  if (leader[1] < target) return null;
  if (second && second[1] === leader[1]) return null;
  return leader[0];
}

/** Match-winner rule: first to `setsToWin` set victories. */
export function checkMatchWinner(setsWon: Record<PlayerId, number>, setsToWin: number): PlayerId | null {
  for (const [id, sets] of Object.entries(setsWon)) {
    if (sets >= setsToWin) return id;
  }
  return null;
}

/** Maximum number of sets that can be played: 2 * setsToWin - 1 for two players (e.g. 5 for first-to-3). */
export function maxSets(setsToWin: number, playerCount = 2): number {
  return playerCount * (setsToWin - 1) + 1;
}

/**
 * "Settball": the player can win the set in the next round
 * (reaching the target and leading even if nobody else scores more than they do).
 */
export function isSetPoint(
  points: Record<PlayerId, number>,
  target: number,
  playerId: PlayerId,
  maxPerRound: number = MAX_POINTS_PER_ROUND,
): boolean {
  const mine = points[playerId] ?? 0;
  const best = mine + maxPerRound;
  if (best < target) return false;
  const othersMax = Math.max(
    0,
    ...Object.entries(points)
      .filter(([id]) => id !== playerId)
      .map(([, p]) => p),
  );
  return best > othersMax;
}
