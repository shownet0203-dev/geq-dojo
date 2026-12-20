import type { Screen } from '../app';
import { DEFAULT_SETTINGS, type Settings } from '../storage';
import { backHeader } from './common';
import { h } from './dom';

const sourceNote: Record<Settings['source'], string> = {
  howl: 'ハウリング音だけを聴き分けます。',
  noise: 'ピンクノイズに埋もれたハウリングを聴き分けます。',
  music: '音楽の上に重なったハウリングを聴き分けます（初回のみ音源をダウンロード）。',
  voice: 'スピーチの上に重なったハウリングを聴き分けます（初回のみ音源をダウンロード）。',
};

type Opt<K extends keyof Settings> = { value: Settings[K]; label: string };

export const settingsScreen: Screen = (app, root) => {
  const s = app.store.settings;
  const peq = s.eqMode === 'peq';

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    s[key] = value;
    app.save();
    if (key === 'theme') app.applyTheme();
    app.go('settings');
  }

  function group<K extends keyof Settings>(key: K, label: string, opts: Opt<K>[]): HTMLElement {
    return h(
      'div',
      { class: 'stack-s', role: 'group', 'aria-label': label },
      h('span', { class: 'muted small' }, label),
      h(
        'div',
        { class: 'segment' },
        ...opts.map((o) =>
          h(
            'button',
            {
              type: 'button',
              class: o.value === s[key] ? 'seg on' : 'seg',
              'aria-pressed': String(o.value === s[key]),
              onclick: () => update(key, o.value),
            },
            o.label,
          ),
        ),
      ),
    );
  }

  function toggle(key: 'offset' | 'dual', label: string, note: string): HTMLElement {
    const input = h('input', { type: 'checkbox', checked: s[key] }) as HTMLInputElement;
    input.addEventListener('change', () => update(key, input.checked));
    return h('label', { class: 'toggle-row' }, h('span', { class: 'stack-s' }, h('span', null, label), h('span', { class: 'muted tiny' }, note)), input);
  }

  root.append(
    h(
      'main',
      { class: 'screen narrow settings' },
      backHeader('設定', () => app.go('top')),
      group('eqMode', 'EQの種類', [
        { value: 'geq', label: 'GEQ（グラフィック）' },
        { value: 'peq', label: 'PEQ（4バンド）' },
      ]),
      peq
        ? h('p', { class: 'muted small' }, '周波数・ゲイン・Q を動かしてハウリングを止め、追い込んだら「決定」で答えます。得点は周波数の誤差で決まり、必要以上に広くカットすると減点です。')
        : group('bands', 'バンド数', [
            { value: 15, label: '15（かんたん）' },
            { value: 31, label: '31（標準）' },
          ]),
      group('source', '音源', [
        { value: 'howl', label: 'ハウリング' },
        { value: 'noise', label: 'ノイズ' },
        { value: 'music', label: '音楽' },
        { value: 'voice', label: '声' },
      ]),
      h('p', { class: 'muted small' }, sourceNote[s.source]),
      group('range', '出題帯域', [
        { value: 'all', label: '全域' },
        { value: 'low', label: '低域' },
        { value: 'mid', label: '中域' },
        { value: 'high', label: '高域' },
      ]),
      group('timeLimit', '制限時間', [
        { value: 0, label: 'なし' },
        { value: 30, label: '30秒' },
        { value: 15, label: '15秒' },
      ]),
      group('threshold', '正解とみなすカット量', [
        { value: 3, label: '-3dB' },
        { value: 6, label: '-6dB' },
        { value: 9, label: '-9dB' },
        { value: 12, label: '-12dB' },
      ]),
      group('count', '1セッションの問題数', [
        { value: 5, label: '5問' },
        { value: 10, label: '10問' },
        { value: 20, label: '20問' },
        { value: 0, label: '無制限' },
      ]),
      ...(peq
        ? []
        : [
            group('answerMode', '回答方法', [
              { value: 'fader', label: 'フェーダー' },
              { value: 'tap', label: 'タップで回答' },
            ]),
            h(
              'p',
              { class: 'muted small' },
              s.answerMode === 'tap'
                ? 'フェーダー画面のまま、鳴っている帯域のフェーダーをタップして答えます。正解するまで続き、正解するとそのまま次の問題に進みます。得点は最初の答えの誤差で決まり、はずれ1回につき10点減点です。'
                : 'フェーダーを下げて、ハウリングが止まったら正解です。',
            ),
            group('faderSize', 'フェーダーのサイズ', [
              { value: 'auto', label: '自動' },
              { value: 's', label: '小' },
              { value: 'm', label: '中' },
              { value: 'l', label: '大' },
            ]),
          ]),
      group('theme', 'テーマ', [
        { value: 'mixer', label: 'ミキサー風' },
        { value: 'flat', label: 'フラット' },
      ]),
      h(
        'div',
        { class: 'stack-s' },
        h('span', { class: 'muted small' }, '上級オプション'),
        h(
          'div',
          { class: 'toggle-list' },
          peq ? null : toggle('offset', '周波数を中心からずらす', '実際の現場のように、ハウリングがバンドの中心周波数からずれて起こります'),
          toggle('dual', '2か所同時にハウリング', '2つのハウリングを同時に止めます（得点は2か所の平均）'),
        ),
      ),
      h(
        'div',
        { class: 'row-between' },
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            onclick: () => {
              const { eqMode, volume, skipNotice } = s;
              Object.assign(s, DEFAULT_SETTINGS, { eqMode, volume, skipNotice });
              app.save();
              app.applyTheme();
              app.go('settings');
            },
          },
          '初期値に戻す',
        ),
        h('span', { class: 'muted small' }, '変更は自動で保存されます'),
      ),
    ),
  );
};
