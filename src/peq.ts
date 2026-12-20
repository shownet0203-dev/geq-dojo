// PEQ（パラメトリック EQ）モードの計算・出題・採点
import { BANDS_31, qFor, regionOf, type Range, type Region } from './bands';
import { peakingDb } from './eq';
import { QUESTION_MAX_FREQ, QUESTION_MIN_FREQ } from './game';

export interface PeqFilter {
  freq: number;
  gain: number;
  q: number;
}

/** グラフとつまみで扱う範囲 */
export const PEQ_FREQ_MIN = 40;
export const PEQ_FREQ_MAX = 16000;
export const PEQ_GAIN_MIN = -18;
export const PEQ_GAIN_MAX = 12;
export const PEQ_Q_MIN = 0.5;
export const PEQ_Q_MAX = 16;
/** 初期の Q。31 バンド GEQ（1/3 オクターブ）と同じ幅 */
export const PEQ_Q_DEFAULT = qFor(31);

/** 誤差（オクターブ）の判定幅。順に「ぴったり」「おしい」「あと少し」 */
export const PEQ_TOLERANCE_OCT = [1 / 12, 1 / 4, 1 / 2];

/** 2 か所同時のとき、最低何オクターブ離すか */
export const PEQ_DUAL_GAP_OCT = 1;

export function peqResponseDb(f: number, filters: PeqFilter[]): number {
  return filters.reduce((sum, x) => sum + peakingDb(f, x.freq, x.gain, x.q), 0);
}

export const octavesBetween = (a: number, b: number) => Math.log2(a / b);

/** 周波数の誤差を、採点で使う距離（0 = ぴったり … 3 = はずれ）に直す */
export function peqDistance(answer: number, correct: number): number {
  const err = Math.abs(octavesBetween(answer, correct));
  const i = PEQ_TOLERANCE_OCT.findIndex((tol) => err <= tol + 1e-9);
  return i < 0 ? PEQ_TOLERANCE_OCT.length : i;
}

/** 最も近い 31 バンドの番号（成績のヒートマップとヒント用） */
export function nearestBand31(f: number): number {
  let best = 0;
  BANDS_31.forEach((c, i) => {
    if (Math.abs(octavesBetween(f, c)) < Math.abs(octavesBetween(f, BANDS_31[best]))) best = i;
  });
  return best;
}

export const peqRegion = (f: number): Region => regionOf(BANDS_31[nearestBand31(f)]);

// 帯域の境目は、regionOf の境目をまたぐ 2 バンドの中間に置く
const LOW_MID = Math.sqrt(200 * 250);
const MID_HIGH = Math.sqrt(2500 * 3150);
const RANGE_BOUNDS: Record<Range, [number, number]> = {
  all: [QUESTION_MIN_FREQ, QUESTION_MAX_FREQ],
  low: [QUESTION_MIN_FREQ, LOW_MID],
  mid: [LOW_MID, MID_HIGH],
  high: [MID_HIGH, QUESTION_MAX_FREQ],
};

/** 出題する周波数。バンドの中心に限らず、範囲内のどこでも（対数で均等に）選ぶ */
export function generatePeqQuestions(range: Range, count: number, dual: boolean, rng: () => number = Math.random): number[][] {
  const draw = ([lo, hi]: [number, number]) => lo * Math.pow(hi / lo, rng());
  /** from から gap オクターブ以上離れた周波数。見つからなければ null */
  const drawAway = (bounds: [number, number], from: number, gap: number): number | null => {
    for (let i = 0; i < 40; i++) {
      const f = draw(bounds);
      if (Math.abs(octavesBetween(f, from)) >= gap) return f;
    }
    return null;
  };
  const bounds = RANGE_BOUNDS[range];
  const out: number[][] = [];
  let prev: number | null = null;
  for (let n = 0; n < count; n++) {
    // 前の問題とほぼ同じ音が続かないようにする
    const first: number = (prev === null ? null : drawAway(bounds, prev, 1 / 3)) ?? draw(bounds);
    prev = first;
    const freqs = [first];
    if (dual) {
      const second =
        drawAway(bounds, first, PEQ_DUAL_GAP_OCT) ??
        drawAway(RANGE_BOUNDS.all, first, PEQ_DUAL_GAP_OCT) ??
        (first > 1000 ? first / 4 : first * 4);
      freqs.push(second);
      freqs.sort((a, b) => a - b);
    }
    out.push(freqs);
  }
  return out;
}

/**
 * 各ハウリングに、カットしているフィルターを 1 つずつ割り当てる（誤差の合計が最小になる組み合わせ）。
 * 割り当てるフィルターがなければ null。1〜2 か所を想定。
 */
export function assignFilters(filters: PeqFilter[], targets: number[], minCut = 1): (PeqFilter | null)[] {
  const picks = filters.filter((x) => x.gain <= -minCut);
  const cost = (t: number, x: PeqFilter | null) => (x ? Math.abs(octavesBetween(x.freq, t)) : 100);
  let best: (PeqFilter | null)[] = targets.map(() => null);
  let bestCost = Infinity;
  const search = (k: number, used: (PeqFilter | null)[], sum: number) => {
    if (k === targets.length) {
      if (sum < bestCost) {
        bestCost = sum;
        best = used;
      }
      return;
    }
    for (const x of [...picks.filter((p) => !used.includes(p)), null]) search(k + 1, [...used, x], sum + cost(targets[k], x));
  };
  search(0, [], 0);
  return best;
}

/** 3dB 以上変化している帯域の広さ（オクターブ）。広いほど音質を損なう */
export function affectedOctaves(filters: PeqFilter[], limitDb = 3): number {
  const step = 1 / 48;
  const total = Math.log2(20000 / 20);
  let n = 0;
  for (let o = 0; o <= total; o += step) if (Math.abs(peqResponseDb(20 * 2 ** o, filters)) >= limitDb - 1e-9) n++;
  return n * step;
}

export const MAX_WIDE_STEPS = 6;

/**
 * 必要以上に広くカットした分を、1/3 オクターブ単位の段数で返す（1 段ごとに減点）。
 * 標準の Q で判定量だけカットしたときの広さ ＋ 1/3 オクターブまでは減点しない。
 */
export function wideCutSteps(filters: PeqFilter[], targets: number[], thresholdDb: number): number {
  const ref = affectedOctaves(targets.map((freq) => ({ freq, gain: -thresholdDb, q: PEQ_Q_DEFAULT })));
  const excess = affectedOctaves(filters) - ref - targets.length / 3;
  return Math.min(MAX_WIDE_STEPS, Math.max(0, Math.ceil(excess * 3 - 1e-9)));
}

/** 周波数を 3 桁で表示する: 87.3 / 432 / 1.72k / 11.3k */
export function exactLabel(f: number): string {
  if (f >= 9995) return `${(f / 1000).toFixed(1)}k`;
  if (f >= 999.5) return `${(f / 1000).toFixed(2)}k`;
  return f < 99.95 ? f.toFixed(1) : `${Math.round(f)}`;
}

/** 4 バンド PEQ の初期状態。どのバンドも全帯域を動かせる */
export const PEQ_BANDS = [
  { name: 'LOW', freq: 125 },
  { name: 'LO-MID', freq: 500 },
  { name: 'HI-MID', freq: 2000 },
  { name: 'HIGH', freq: 8000 },
] as const;

export const defaultFilters = (): PeqFilter[] => PEQ_BANDS.map(({ freq }) => ({ freq, gain: 0, q: PEQ_Q_DEFAULT }));
