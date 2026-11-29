import { REGION_LABEL } from '../bands';
import { SOURCE_LABEL, type Settings } from '../storage';
import { h, icon, ICONS } from './dom';

export function settingChips(s: Settings): HTMLElement {
  const chips = [
    `${s.bands}バンド`,
    SOURCE_LABEL[s.source],
    `判定 -${s.threshold}dB`,
    s.range === 'all' ? '全域' : REGION_LABEL[s.range],
    s.timeLimit ? `${s.timeLimit}秒` : null,
    s.offset ? 'ずらし' : null,
    s.dual ? '2か所' : null,
    s.answerMode === 'tap' ? 'タップ回答' : null,
    s.count ? `${s.count}問` : '無制限',
  ].filter(Boolean) as string[];
  return h('div', { class: 'chips' }, ...chips.map((c) => h('span', { class: 'chip' }, c)));
}

export function backHeader(title: string, onBack: () => void): HTMLElement {
  return h(
    'header',
    { class: 'page-header' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': '戻る', onclick: onBack }, icon(ICONS.back, 22)),
    h('h1', null, title),
  );
}

