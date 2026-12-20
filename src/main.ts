import './style.css';
import type { App, Screen, ScreenName } from './app';
import { AudioEngine } from './audio';
import { loadStore, saveStore } from './storage';
import { peqTrainingScreen } from './ui/peqtraining';
import { practiceScreen } from './ui/practice';
import { safetyScreen } from './ui/safety';
import { settingsScreen } from './ui/settings';
import { statsScreen } from './ui/stats';
import { summaryScreen } from './ui/summary';
import { topScreen } from './ui/top';
import { trainingScreen } from './ui/training';

const screens: Record<ScreenName, Screen> = {
  top: topScreen,
  safety: safetyScreen,
  settings: settingsScreen,
  training: (app, root, data) => (app.store.settings.eqMode === 'peq' ? peqTrainingScreen : trainingScreen)(app, root, data),
  summary: summaryScreen,
  practice: practiceScreen,
  stats: statsScreen,
};

const root = document.getElementById('app')!;
let cleanup: (() => void) | void;

const app: App = {
  store: loadStore(),
  audio: new AudioEngine(),
  playStartedAt: null,
  go(screen, data) {
    if (cleanup) cleanup();
    root.replaceChildren();
    root.dataset.screen = screen;
    cleanup = screens[screen](app, root, data);
    window.scrollTo(0, 0);
  },
  save() {
    saveStore(app.store);
  },
  applyTheme() {
    const theme = app.store.settings.theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'flat' ? '#f4f5f7' : '#121316');
  },
};

app.audio.setVolume(app.store.settings.volume);
app.applyTheme();
app.go('top');

// PWA: 本番ビルドだけ Service Worker を登録する（開発中はキャッシュで混乱しないように）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then(
        () =>
          // ページが Service Worker の管理下に入ってから（clients.claim 後に）取得し直す
          new Promise<void>((resolve) => {
            if (navigator.serviceWorker.controller) resolve();
            else navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
          }),
      )
      .then(() => {
        // 初回訪問でも、すでに読み込んだ JS・CSS をキャッシュに入れてオフラインで開けるようにする
        for (const e of performance.getEntriesByType('resource')) {
          if (new URL(e.name).origin === location.origin) void fetch(e.name).catch(() => {});
        }
      })
      .catch(() => {
        // 登録できなくてもアプリは普通に動く
      });
  });
}
