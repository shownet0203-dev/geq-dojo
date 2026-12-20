import { REGION_LABEL } from '../bands';
import { SOURCE_LABEL, type Settings } from '../storage';
import { h, icon, ICONS } from './dom';

export function settingChips(s: Settings): HTMLElement {
  const peq = s.eqMode === 'peq';
  const chips = [
    peq ? '4バンドPEQ' : `${s.bands}バンド`,
    SOURCE_LABEL[s.source],
    `判定 -${s.threshold}dB`,
    s.range === 'all' ? '全域' : REGION_LABEL[s.range],
    s.timeLimit ? `${s.timeLimit}秒` : null,
    s.offset && !peq ? 'ずらし' : null,
    s.dual ? '2か所' : null,
    s.answerMode === 'tap' && !peq ? 'タップ回答' : null,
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


/**
 * Enter キーで主ボタンを押せるようにする（PC 向け）。
 * ボタンや入力欄にフォーカスがあるときは、そちらの標準動作を優先する。後片付け関数を返す。
 */
export function enterToClick(button: HTMLButtonElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'A' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    button.click();
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
