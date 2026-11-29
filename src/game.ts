import { regionOf, type Range } from './bands';
import type { Outcome, Score } from './scoring';

export interface QuestionResult extends Outcome {
  score: Score;
}

export function allowedIndices(centers: number[], range: Range): number[] {
  const all = centers.map((_, i) => i);
  if (range === 'all') return all;
  return all.filter((i) => regionOf(centers[i]) === range);
}

/** 出題する帯域のインデックス列。同じバンドが連続しないようにする */
export function generateQuestions(
  centers: number[],
  range: Range,
  count: number,
  rng: () => number = Math.random,
): number[] {
  const pool = allowedIndices(centers, range);
  const out: number[] = [];
  for (let n = 0; n < count; n++) {
    let pick = pool[Math.floor(rng() * pool.length)];
    let guard = 0;
    while (pool.length > 1 && pick === out[out.length - 1] && guard++ < 20) {
      pick = pool[Math.floor(rng() * pool.length)];
    }
    out.push(pick);
  }
  return out;
}

/** バンド差をオクターブ表記にする: 31 バンドで -1 → "-1/3"、+3 → "+1" */
export function formatOctaves(deltaBands: number, stepThirds: number): string {
  const num = deltaBands * stepThirds;
  if (num === 0) return '0';
  const sign = num > 0 ? '+' : '-';
  const a = Math.abs(num);
  return a % 3 === 0 ? `${sign}${a / 3}` : `${sign}${a}/3`;
}
