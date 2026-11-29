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
  count: 5 | 10 | 20;
  theme: Theme;
  source: Source;
  range: Range;
  timeLimit: 0 | 15 | 30;
  volume: number; // 0..1
  skipNotice: boolean;
}

export interface SessionRecord {
  date: string;
  bands: BandCount;
  count: number;
  threshold: number;
  source?: Source;
  score: number;
  max: number;
  perfect: number;
  near: number;
  miss: number;
}

export interface Store {
  settings: Settings;
  best: Record<string, number>;
  history: SessionRecord[];
}

export const DEFAULT_SETTINGS: Settings = {
  bands: 31,
  threshold: 6,
  count: 10,
  theme: 'mixer',
  source: 'howl',
  range: 'all',
  timeLimit: 0,
  volume: 0.4,
  skipNotice: false,
};

export function bestKey(bands: BandCount, count: number, source: Source = 'howl'): string {
  return source === 'howl' ? `${bands}-${count}` : `${bands}-${count}-${source}`;
}

export function loadStore(): Store {
  const fresh: Store = { settings: { ...DEFAULT_SETTINGS }, best: {}, history: [] };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh;
    const data = JSON.parse(raw) as Partial<Store>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
      best: data.best ?? {},
      history: Array.isArray(data.history) ? data.history : [],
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
