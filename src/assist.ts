/**
 * スピーカー補正: 小型スピーカーで鳴らない低音を、倍音で「聞こえる音」にする。
 * 基音が出なくても 2〜5 倍音があれば、耳は元の低い音の高さとして感じる（ミッシング・ファンダメンタル）。
 * 250Hz 以下で効き始め、50Hz 以下で最大になる。
 */
export const ASSIST_FULL_BELOW = 50;
export const ASSIST_START_BELOW = 250;
const BASE_WEIGHTS = [0.7, 0.55, 0.45, 0.35]; // 2, 3, 4, 5 倍音

export interface Harmonic {
  ratio: number;
  gain: number;
}

export function assistAmount(freq: number): number {
  return Math.min(1, Math.max(0, (ASSIST_START_BELOW - freq) / (ASSIST_START_BELOW - ASSIST_FULL_BELOW)));
}

/** 足す倍音の一覧（補正が不要な周波数では空） */
export function assistHarmonics(freq: number): Harmonic[] {
  const a = assistAmount(freq);
  if (a === 0) return [];
  return BASE_WEIGHTS.map((w, i) => ({ ratio: i + 2, gain: w * a }));
}
