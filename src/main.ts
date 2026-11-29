import './style.css';
import type { App, Screen, ScreenName } from './app';
import { AudioEngine } from './audio';
import { loadStore, saveStore } from './storage';
import { practiceScreen } from './ui/practice';
import { safetyScreen } from './ui/safety';
import { settingsScreen } from './ui/settings';
import { summaryScreen } from './ui/summary';
import { topScreen } from './ui/top';
import { trainingScreen } from './ui/training';

const screens: Record<ScreenName, Screen> = {
  top: topScreen,
  safety: safetyScreen,
  settings: settingsScreen,
  training: trainingScreen,
  summary: summaryScreen,
  practice: practiceScreen,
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
