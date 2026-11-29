import type { Screen } from '../app';
import { enterToClick } from './common';
import { h, icon, ICONS } from './dom';

export const safetyScreen: Screen = (app, root) => {
  const s = app.store.settings;
  let testing = false;

  const testBtn = h('button', { type: 'button', class: 'btn outline' }, icon(ICONS.play, 16), 'テスト音を鳴らす');
  const setTesting = (on: boolean) => {
    testing = on;
    if (on) app.audio.startTestTone();
    else app.audio.stopTones();
    testBtn.replaceChildren(icon(on ? ICONS.stop : ICONS.play, 16), on ? 'テスト音を止める' : 'テスト音を鳴らす');
    testBtn.setAttribute('aria-pressed', String(on));
  };
  testBtn.addEventListener('click', () => setTesting(!testing));

  const slider = h('input', {
    type: 'range',
    min: '0',
    max: '100',
    value: String(Math.round(s.volume * 100)),
    'aria-label': 'アプリ内音量',
  }) as HTMLInputElement;
  slider.addEventListener('input', () => {
    s.volume = Number(slider.value) / 100;
    app.audio.setVolume(s.volume);
  });
  slider.addEventListener('change', () => app.save());

  const skip = h('input', { type: 'checkbox', checked: s.skipNotice }) as HTMLInputElement;
  skip.addEventListener('change', () => {
    s.skipNotice = skip.checked;
    app.save();
  });

  const notice = s.skipNotice
    ? null
    : h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'safety-head' },
          h('div', { class: 'safety-icon' }, icon(ICONS.phones, 36)),
          h('h1', null, '音量にご注意ください'),
          h('p', { class: 'muted' }, 'ハウリング音は高い音圧で鳴り続けるため、耳に強い負担がかかります。'),
        ),
        h(
          'ul',
          { class: 'panel notice-list' },
          h('li', null, '端末の音量を下げてから始めてください'),
          h('li', null, 'ヘッドホンでは 30 分ごとに休憩を'),
          h('li', null, '画面右上の「停止」でいつでも音を止められます'),
        ),
      );

  const startBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn primary grow2',
      onclick: () => {
        setTesting(false);
        app.audio.ensure(); // ユーザー操作の中で AudioContext を起こす
        app.playStartedAt ??= Date.now();
        app.go('training');
      },
    },
    s.skipNotice ? '始める' : '理解して始める',
    h('span', { class: 'kbd-only kbd-key' }, 'Enter'),
  ) as HTMLButtonElement;

  root.append(
    h(
      'main',
      { class: 'screen narrow safety' },
      notice ?? h('h1', { class: 'screen-title' }, '音量チェック'),
      h(
        'div',
        { class: 'panel stack' },
        h('div', { class: 'row-between' }, h('strong', null, '音量チェック'), h('span', { class: 'muted small' }, '1kHz テスト音')),
        testBtn,
        h('label', { class: 'stack-s' }, 'アプリ内音量', slider),
        h('div', { class: 'row-between muted small' }, h('span', null, '小'), h('span', null, '上限（リミッター）')),
        h('p', { class: 'muted small' }, 'テスト音が「はっきり聞こえるが、うるさくない」音量に合わせてください。'),
      ),
      h('label', { class: 'check' }, skip, '次回から注意文を省略する（音量チェックは毎回表示）'),
      h(
        'div',
        { class: 'bottom-actions' },
        h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('top') }, '戻る'),
        startBtn,
      ),
    ),
  );

  const offEnter = enterToClick(startBtn);
  return () => {
    offEnter();
    app.audio.stopTones();
  };
};
