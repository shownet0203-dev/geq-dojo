// グラフィック EQ の周波数特性を計算する（RBJ Audio EQ Cookbook のピーキング EQ）

const FS = 48000;

/** 1 バンド分のピーキングフィルターの、周波数 f における応答 (dB) */
export function peakingDb(f: number, f0: number, gainDb: number, q: number, fs = FS): number {
  if (gainDb === 0) return 0;
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cosw0 = Math.cos(w0);

  const b0 = 1 + alpha * A;
  const b1 = -2 * cosw0;
  const b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A;
  const a1 = -2 * cosw0;
  const a2 = 1 - alpha / A;

  const w = (2 * Math.PI * f) / fs;
  const mag = (c0: number, c1: number, c2: number) => {
    const re = c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w);
    const im = -(c1 * Math.sin(w) + c2 * Math.sin(2 * w));
    return Math.hypot(re, im);
  };
  return 20 * Math.log10(mag(b0, b1, b2) / mag(a0, a1, a2));
}

/** 全バンドを直列に通したときの、周波数 f における合計応答 (dB) */
export function eqResponseDb(f: number, centers: number[], gains: number[], q: number): number {
  let sum = 0;
  for (let i = 0; i < centers.length; i++) sum += peakingDb(f, centers[i], gains[i] ?? 0, q);
  return sum;
}

/**
 * ハウリングの強さ（1 = そのまま、0 = 停止）。
 * EQ 応答がカット量の閾値に届くと 0、ブーストすると最大 1.3 まで強まる。
 */
export function howlLevel(eqDb: number, thresholdDb: number): number {
  return Math.min(1.3, Math.max(0, 1 + eqDb / thresholdDb));
}

/**
 * 正解バンドをちょうど判定カット量だけ下げたとき、ハウリング周波数 f で下がる量 (dB, 正の値)。
 * 周波数をずらした出題でも、正解バンドを判定量カットすれば止まるようにするための実効的な閾値。
 */
export function effectiveThreshold(f: number, center: number, thresholdDb: number, q: number): number {
  return -peakingDb(f, center, -thresholdDb, q);
}
