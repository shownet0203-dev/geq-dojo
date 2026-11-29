// ISO 標準中心周波数
export const BANDS_31 = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];
export const BANDS_15 = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];

export type BandCount = 15 | 31;
export type Region = 'low' | 'mid' | 'high';
export type Range = 'all' | Region;

export const REGION_LABEL: Record<Region, string> = { low: '低域', mid: '中域', high: '高域' };

export function bandsFor(n: BandCount): number[] {
  return n === 31 ? BANDS_31 : BANDS_15;
}

/** 定 Q の 1/3 オクターブ (31) / 2/3 オクターブ (15) グラフィック EQ の Q 値 */
export function qFor(n: BandCount): number {
  const octaves = n === 31 ? 1 / 3 : 2 / 3;
  const r = Math.pow(2, octaves);
  return Math.sqrt(r) / (r - 1);
}

/** 1 バンドあたりのオクターブ数の分子（分母は 3） */
export function octaveStepThirds(n: BandCount): number {
  return n === 31 ? 1 : 2;
}

export function regionOf(f: number): Region {
  if (f <= 200) return 'low';
  if (f <= 2500) return 'mid';
  return 'high';
}

/** 表示用ラベル: 1600 → "1.6k", 31.5 → "31.5" */
export function freqLabel(f: number): string {
  if (f >= 1000) return `${Number((f / 1000).toFixed(2))}k`;
  return `${f}`;
}

/** 練習モードで表示する、帯域の聴こえ方の目安 */
export function bandCharacter(f: number): string {
  if (f <= 40) return '超低域。音というより振動。空調やステージの床鳴り';
  if (f <= 80) return 'キックやベースの胴鳴り。ハウリングは「ブーン」とうなる';
  if (f <= 160) return '低音の太さ。出すぎると全体がこもる';
  if (f <= 315) return '声や楽器の暖かさ。出すぎると濁る';
  if (f <= 630) return '鼻にかかった「ボー」というこもり';
  if (f <= 1250) return '声の芯。電話の声のような帯域';
  if (f <= 2500) return '声の存在感。ボーカルマイクのハウリングが出やすい';
  if (f <= 5000) return '子音の明瞭さ。耳に刺さりやすい';
  if (f <= 8000) return '「サ行」の歯擦音、シンバルのアタック';
  return '空気感やきらびやかさ。年齢とともに聞こえにくくなる帯域';
}
