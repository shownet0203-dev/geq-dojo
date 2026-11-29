import type { Screen } from '../app';
import { bestKey, SOURCE_LABEL } from '../storage';
import { enterToClick, settingChips } from './common';
import { h, icon, ICONS } from './dom';

const DECOR = [30, 34, 38, 40, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 62, 58, 54, 90, 52, 56, 58, 60, 58, 54, 50, 46, 42, 38, 34];

export const topScreen: Screen = (app, root) => {
  const s = app.store.settings;
  const best = app.store.best[bestKey(s)];

  const startBtn = h(
    'button',
    { type: 'button', class: 'btn primary big', onclick: () => app.go('safety') },
    'トレーニング開始',
    h('span', { class: 'kbd-only kbd-key' }, 'Enter'),
  ) as HTMLButtonElement;

  root.append(
    h(
      'main',
      { class: 'screen narrow top' },
      h(
        'div',
        { class: 'hero' },
        h('span', { class: 'eyebrow' }, 'GRAPHIC EQ TRAINER'),
        h('h1', { class: 'title' }, 'GEQ道場'),
        h('p', { class: 'lead' }, 'ハウリングを聴き分けて、止める。'),
      ),
      h(
        'div',
        { class: 'decor panel', 'aria-hidden': 'true' },
        ...DECOR.map((v, i) => h('div', { class: i === 19 ? 'bar hot' : 'bar', style: `height:${v}%` })),
      ),
      h(
        'div',
        { class: 'stack' },
        startBtn,
        settingChips(s),
      ),
      h(
        'div',
        { class: 'menu-grid' },
        h('button', { type: 'button', class: 'menu-card', onclick: () => app.go('practice') }, icon(ICONS.wave, 22), '練習モード'),
        h('button', { type: 'button', class: 'menu-card', onclick: () => app.go('stats') }, icon(ICONS.chart, 22), '成績'),
        h('button', { type: 'button', class: 'menu-card', onclick: () => app.go('settings') }, icon(ICONS.gear, 22), '設定'),
      ),
      h(
        'div',
        { class: 'panel row-between' },
        h('span', { class: 'muted' }, `${s.count ? 'ベスト' : 'ベスト平均'}（${s.bands}バンド・${SOURCE_LABEL[s.source]}${s.offset ? '・ずらし' : ''}${s.dual ? '・2か所' : ''}${s.answerMode === 'tap' ? '・タップ' : ''}・${s.count ? `${s.count}問` : '無制限'}）`),
        h('span', { class: 'mono big-num' }, best != null ? (s.count ? String(best) : `${best}点/問`) : '—'),
      ),
      h(
        'p',
        { class: 'notice-line' },
        icon(ICONS.warn, 16),
        h('span', null, 'ハウリング音は耳に負担がかかります。音量を下げてからお使いください。ログイン不要・データは端末内にのみ保存されます。'),
      ),
    ),
  );
  return enterToClick(startBtn);
};
