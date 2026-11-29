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
    `${s.count}問`,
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

/** スピーカー補正のチェックボックス（音量チェック・練習モード・設定で共通） */
export function speakerAssistToggle(app: import('../app').App, onChange?: () => void): HTMLElement {
  const s = app.store.settings;
  const input = h('input', { type: 'checkbox', checked: s.speakerAssist }) as HTMLInputElement;
  input.addEventListener('change', () => {
    s.speakerAssist = input.checked;
    app.audio.setSpeakerAssist(input.checked);
    app.save();
    onChange?.();
  });
  return h(
    'label',
    { class: 'toggle-row' },
    h(
      'span',
      { class: 'stack-s' },
      h('span', null, 'スピーカー補正（低音を聞こえやすく）'),
      h('span', { class: 'muted tiny' }, 'スマホやノートPCのスピーカーでは鳴らない低音に倍音を足して、音の高さが分かるようにします。ヘッドホンや PA ではオフがおすすめ'),
    ),
    input,
  );
}
