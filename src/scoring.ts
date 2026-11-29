// 採点ロジック（要件定義書 4.4）

export const DISTANCE_POINTS = [100, 50, 20];
export const MAX_TIME_BONUS = 20;
export const HINT_PENALTY = 20;
export const OVERCUT_PENALTY = 5;
export const MAX_PER_QUESTION = DISTANCE_POINTS[0] + MAX_TIME_BONUS;

export type EndKind = 'solved' | 'timeout' | 'gaveup';

export interface Outcome {
  kind: EndKind;
  correctIndex: number;
  answerIndex: number | null;
  timeSec: number;
  hintUsed: boolean;
  overCuts: number;
}

export interface Score {
  distance: number | null;
  base: number;
  timeBonus: number;
  hintPenalty: number;
  overCutPenalty: number;
  total: number;
}

/** 最も大きくカットしたバンド（minCut dB 以上カットしたものに限る）。なければ null */
export function pickAnswerBand(gains: number[], minCut = 1): number | null {
  let idx: number | null = null;
  let min = -minCut;
  gains.forEach((g, i) => {
    if (g <= min) {
      min = g;
      idx = i;
    }
  });
  return idx;
}

/** 回答バンド以外で limit dB 以上カットしたバンドの数（音質を損なう余計な操作） */
export function countOverCuts(gains: number[], answerIndex: number | null, limit = 3): number {
  return gains.filter((g, i) => i !== answerIndex && g <= -limit).length;
}

export function centsError(answerFreq: number, correctFreq: number): number {
  return Math.round(1200 * Math.log2(answerFreq / correctFreq));
}

/**
 * timeScale: 時間ボーナスが 0 になる秒数（制限時間、なければ 30 秒）
 * 時間切れのときは距離点を半分にし、時間ボーナスはなし。
 */
export function scoreQuestion(o: Outcome, timeScale = 30): Score {
  if (o.kind === 'gaveup' || o.answerIndex === null) {
    return { distance: null, base: 0, timeBonus: 0, hintPenalty: 0, overCutPenalty: 0, total: 0 };
  }
  const distance = Math.abs(o.answerIndex - o.correctIndex);
  const full = DISTANCE_POINTS[distance] ?? 0;
  const base = o.kind === 'solved' ? full : Math.round(full / 2);
  const timeBonus =
    o.kind === 'solved' && base > 0 ? Math.round(MAX_TIME_BONUS * Math.max(0, 1 - o.timeSec / timeScale)) : 0;
  const hintPenalty = o.hintUsed ? HINT_PENALTY : 0;
  const overCutPenalty = OVERCUT_PENALTY * o.overCuts;
  const total = Math.max(0, base + timeBonus - hintPenalty - overCutPenalty);
  return { distance, base, timeBonus, hintPenalty, overCutPenalty, total };
}
