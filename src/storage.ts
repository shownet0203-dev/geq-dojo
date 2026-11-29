import type { BandCount, Range } from './bands';

const KEY = 'geq-dojo:v1';

export type Theme = 'mixer' | 'flat';
export type Source = 'howl' | 'noise' | 'music' | 'voice';

export const SOURCE_LABEL: Record<Source, string> = {
  howl: 'ハウリングのみ',
  noise: 'ピンクノイズ',
  music: '音楽',
  voice: '声',
};

export interface Settings {
  bands: BandCount;
  threshold: 3 | 6 | 9 | 12;
  /** 0 = 無制限（自分で終了するまで続く） */
  count: 0 | 5 | 10 | 20;
  theme: Theme;
  source: Source;
  range: Range;
  timeLimit: 0 | 15 | 30;
  /** フェーダーの太さ。auto は画面幅に合わせる（PC は全バンドが収まる） */
  faderSize: 'auto' | 's' | 'm' | 'l';
  /** 回答方法: フェーダーを下げてハウリングを止める／周波数ボタンをタップして答える */
  answerMode: 'fader' | 'tap';
  /** 上級: ハウリング周波数を中心からずらす */
  offset: boolean;
  /** 上級: 2 か所同時にハウリング */
  dual: boolean;
  volume: number; // 0..1
  skipNotice: boolean;
}

export interface SessionRecord {
  date: string;
  bands: BandCount;
  count: number;
  threshold: number;
  source?: Source;
  offset?: boolean;
  dual?: boolean;
  answerMode?: 'fader' | 'tap';
  score: number;
  max: number;
  perfect: number;
  near: number;
  miss: number;
}

/** バンドごとの出題数と、ぴったり正解した数（成績画面のヒートマップ用） */
export interface BandStats {
  n: number[];
  hit: number[];
}

export interface Store {
  settings: Settings;
  best: Record<string, number>;
  history: SessionRecord[];
  /** キーはバンド数（"15" / "31"） */
  bandStats: Record<string, BandStats>;
}

export const DEFAULT_SETTINGS: Settings = {
  bands: 31,
  threshold: 6,
  count: 0,
  theme: 'mixer',
  source: 'howl',
  range: 'all',
  timeLimit: 0,
  faderSize: 'auto',
  answerMode: 'fader',
  offset: false,
  dual: false,
  volume: 0.4,
  skipNotice: false,
};

/** ベストスコアの記録キー。難しさが変わる条件（音源・上級オプション）ごとに分ける */
export function bestKey(s: Pick<Settings, 'bands' | 'count' | 'source' | 'offset' | 'dual' | 'answerMode'>): string {
  let key = `${s.bands}-${s.count}`;
  if (s.source !== 'howl') key += `-${s.source}`;
  if (s.offset) key += '-offset';
  if (s.dual) key += '-dual';
  if (s.answerMode === 'tap') key += '-tap';
  return key;
}

export function loadStore(): Store {
  const fresh: Store = { settings: { ...DEFAULT_SETTINGS }, best: {}, history: [], bandStats: {} };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh;
    const data = JSON.parse(raw) as Partial<Store>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
      best: data.best ?? {},
      history: Array.isArray(data.history) ? data.history : [],
      bandStats: data.bandStats ?? {},
    };
  } catch {
    return fresh;
  }
}

export function saveStore(store: Store): void {
  try {
    store.history = store.history.slice(-100);
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // プライベートモードなどで保存できなくても動作は続ける
  }
}

export function recordBandStats(store: Store, bands: BandCount, targets: { correctIndex: number; answerIndex: number | null }[]): void {
  const len = bands;
  const st = (store.bandStats[String(bands)] ??= { n: Array(len).fill(0), hit: Array(len).fill(0) });
  for (const t of targets) {
    st.n[t.correctIndex] = (st.n[t.correctIndex] ?? 0) + 1;
    if (t.answerIndex === t.correctIndex) st.hit[t.correctIndex] = (st.hit[t.correctIndex] ?? 0) + 1;
  }
}
