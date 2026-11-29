import { regionOf, type BandCount, type Range } from './bands';
import type { Outcome, Score } from './scoring';

export interface QuestionResult extends Outcome {
  score: Score;
}

/** 1 問分の出題: ハウリングを起こすバンドと、その実際の周波数 */
export interface Question {
  indices: number[];
  freqs: number[];
}

export interface QuestionOptions {
  range: Range;
  count: number;
  bands: BandCount;
  /** ハウリング周波数を中心周波数からずらす */
  offset?: boolean;
  /** 2 か所同時にハウリングを起こす */
  dual?: boolean;
}

/** ずらしの最大幅（オクターブ）。バンド間隔の半分未満なので、最寄りバンドは変わらない */
export function maxOffsetOctaves(bands: BandCount): number {
  return bands === 31 ? 1 / 8 : 1 / 4;
}

/** 2 か所同時のとき、2 つのハウリングを最低何バンド離すか */
export function minDualGap(bands: BandCount): number {
  return bands === 31 ? 3 : 2;
}

/**
 * 出題に使う周波数の範囲（練習モードでは全バンドを聴ける）。
 * 50Hz 以下は「バタバタ」という振動音になって音程が分からず、16kHz 以上は再生環境で音が崩れるため除外する。
 * トレーニング画面のフェーダーもこの範囲だけ表示する。
 */
export const QUESTION_MIN_FREQ = 63;
export const QUESTION_MAX_FREQ = 12500;

export function isPlayable(f: number): boolean {
  return f >= QUESTION_MIN_FREQ && f <= QUESTION_MAX_FREQ;
}

export function allowedIndices(centers: number[], range: Range): number[] {
  const all = centers.map((_, i) => i).filter((i) => isPlayable(centers[i]));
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

/** 上級オプション込みの出題を作る */
export function generateSession(centers: number[], o: QuestionOptions, rng: () => number = Math.random): Question[] {
  const firsts = generateQuestions(centers, o.range, o.count, rng);
  const pool = allowedIndices(centers, o.range);
  const gap = minDualGap(o.bands);
  const maxOct = maxOffsetOctaves(o.bands);
  const freqOf = (i: number) => {
    if (!o.offset) return centers[i];
    return centers[i] * Math.pow(2, (rng() * 2 - 1) * maxOct);
  };
  return firsts.map((first) => {
    const indices = [first];
    if (o.dual) {
      let cands = pool.filter((i) => Math.abs(i - first) >= gap);
      if (cands.length === 0) cands = allowedIndices(centers, 'all').filter((i) => Math.abs(i - first) >= gap);
      indices.push(cands[Math.floor(rng() * cands.length)]);
      indices.sort((a, b) => a - b);
    }
    return { indices, freqs: indices.map(freqOf) };
  });
}

/** バンド差をオクターブ表記にする: 31 バンドで -1 → "-1/3"、+3 → "+1" */
export function formatOctaves(deltaBands: number, stepThirds: number): string {
  const num = deltaBands * stepThirds;
  if (num === 0) return '0';
  const sign = num > 0 ? '+' : '-';
  const a = Math.abs(num);
  return a % 3 === 0 ? `${sign}${a / 3}` : `${sign}${a}/3`;
}
