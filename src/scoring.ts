// 採点ロジック（要件定義書 4.4）

export const DISTANCE_POINTS = [100, 50, 20];
export const MAX_TIME_BONUS = 20;
export const HINT_PENALTY = 20;
export const OVERCUT_PENALTY = 5;
/** タップ回答で外した 1 回あたりの減点 */
export const MISS_PENALTY = 10;
export const MAX_PER_QUESTION = DISTANCE_POINTS[0] + MAX_TIME_BONUS;

export type EndKind = 'solved' | 'timeout' | 'gaveup';

/** 1 か所のハウリング */
export interface TargetOutcome {
  /** 正解バンド（ハウリング周波数に最も近いバンド） */
  correctIndex: number;
  answerIndex: number | null;
  /** 実際のハウリング周波数（ずらしオプションでは中心周波数と異なる） */
  freq: number;
  /** PEQ の回答周波数 */
  answerFreq?: number | null;
  /** PEQ の誤差の段階（バンド番号ではなく周波数の誤差で決める）。指定があれば採点に優先して使う */
  distance?: number | null;
}

export interface Outcome {
  kind: EndKind;
  targets: TargetOutcome[];
  timeSec: number;
  hintUsed: boolean;
  overCuts: number;
  /** タップ回答で外した回数（正解するまで続けるため） */
  misses?: number;
}

export interface Score {
  /** 最も離れていたハウリングのバンド差。回答なしなら null */
  distance: number | null;
  base: number;
  timeBonus: number;
  hintPenalty: number;
  overCutPenalty: number;
  missPenalty: number;
  total: number;
}

export function targetDistance(t: TargetOutcome): number | null {
  if (t.distance !== undefined) return t.distance;
  return t.answerIndex === null ? null : Math.abs(t.answerIndex - t.correctIndex);
}

/** 最も大きくカットしたバンド（minCut dB 以上カットしたものに限る）。なければ null */
export function pickAnswerBand(gains: number[], minCut = 1): number | null {
  return mostCut(gains, minCut)[0] ?? null;
}

function mostCut(gains: number[], minCut: number): number[] {
  return gains
    .map((g, i) => ({ g, i }))
    .filter((x) => x.g <= -minCut)
    .sort((a, b) => a.g - b.g || a.i - b.i)
    .map((x) => x.i);
}

/**
 * 各ハウリングに回答バンドを割り当てる。
 * 大きくカットした順に上位 n バンドを取り、バンド差の合計が最小になる組み合わせで対応させる。
 */
export function assignAnswers(gains: number[], correct: number[], minCut = 1): (number | null)[] {
  const picks = mostCut(gains, minCut).slice(0, correct.length);
  const cost = (c: number, a: number | undefined) => (a === undefined ? 1000 : Math.abs(a - c));
  if (correct.length === 1) return [picks[0] ?? null];
  // 2 か所まで想定（全順列を試す）
  const perms = permutations(correct.map((_, i) => i));
  let best: number[] = perms[0];
  let bestCost = Infinity;
  for (const p of perms) {
    const c = p.reduce((sum, pick, ti) => sum + cost(correct[ti], picks[pick]), 0);
    if (c < bestCost) {
      bestCost = c;
      best = p;
    }
  }
  return best.map((pick) => picks[pick] ?? null);
}

function permutations(xs: number[]): number[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

/** 回答バンド以外で limit dB 以上カットしたバンドの数（音質を損なう余計な操作） */
export function countOverCuts(gains: number[], answers: (number | null)[], limit = 3): number {
  return gains.filter((g, i) => !answers.includes(i) && g <= -limit).length;
}

export function centsError(answerFreq: number, correctFreq: number): number {
  return Math.round(1200 * Math.log2(answerFreq / correctFreq));
}

/**
 * timeScale: 時間ボーナスが 0 になる秒数（制限時間、なければ 30 秒）
 * 時間切れのときは距離点を半分にし、時間ボーナスはなし。
 * 2 か所同時のときは、各ハウリングの距離点の平均を基本点にする。
 */
export function scoreQuestion(o: Outcome, timeScale = 30): Score {
  const zero = { distance: null, base: 0, timeBonus: 0, hintPenalty: 0, overCutPenalty: 0, missPenalty: 0, total: 0 };
  const dists = o.targets.map(targetDistance);
  if (o.kind === 'gaveup' || dists.every((d) => d === null)) return zero;
  const points = dists.map((d) => {
    if (d === null) return 0;
    const full = DISTANCE_POINTS[d] ?? 0;
    return o.kind === 'solved' ? full : Math.round(full / 2);
  });
  const base = Math.round(points.reduce((a, b) => a + b, 0) / points.length);
  const distance = dists.includes(null) ? null : Math.max(...(dists as number[]));
  const timeBonus =
    o.kind === 'solved' && base > 0 ? Math.round(MAX_TIME_BONUS * Math.max(0, 1 - o.timeSec / timeScale)) : 0;
  const hintPenalty = o.hintUsed ? HINT_PENALTY : 0;
  const overCutPenalty = OVERCUT_PENALTY * o.overCuts;
  const missPenalty = MISS_PENALTY * (o.misses ?? 0);
  const total = Math.max(0, base + timeBonus - hintPenalty - overCutPenalty - missPenalty);
  return { distance, base, timeBonus, hintPenalty, overCutPenalty, missPenalty, total };
}
