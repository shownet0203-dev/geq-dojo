import type { AudioEngine } from './audio';
import type { QuestionResult } from './game';
import type { Settings, Store } from './storage';

export type ScreenName = 'top' | 'safety' | 'settings' | 'training' | 'summary' | 'practice' | 'stats';

export interface PracticeData {
  bands?: import('./bands').BandCount;
  /** 強調表示するバンドのインデックス（苦手帯域） */
  highlight?: number[];
}

export interface SummaryData {
  results: QuestionResult[];
  settings: Settings;
}

export interface App {
  store: Store;
  audio: AudioEngine;
  /** 最初にトレーニングを始めた時刻（休憩の案内に使う） */
  playStartedAt: number | null;
  go(screen: ScreenName, data?: unknown): void;
  save(): void;
  applyTheme(): void;
}

/** 画面は root に描画し、後片付け関数を返せる */
export type Screen = (app: App, root: HTMLElement, data?: unknown) => void | (() => void);
